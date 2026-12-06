import pg from 'pg';
import { expect, test, type Browser, type Page } from '@playwright/test';

// Issue #48 Phase 1: IdP グループ → ロール → LLM provider 利用許可の E2E。
//
// 前提:
//   - playwright.config.ts が偽 OIDC IdP (http://127.0.0.1:3200) を起動する。
//   - マイグレーション 016 のシード: RMG_Waritsu_admin → admin、allowlist admin×mock=true。
//   - OIDC ログイン後の session Cookie がモック認証より優先される (src/server/auth.ts)。
//   - engineer スロットは 1 つだけなので、枠を使ったテストは最後に枠を解放する。

const IDP_USER_COOKIE = 'fake_upn';
const IDP_GROUPS_COOKIE = 'fake_groups';
const ENGINEER_SLOT = 4;

// シードは engineer 枠 (slot 4) を session-engineer で占有しており、start が
// 許可評価まで到達できない。dashboard.spec（先頭実行）が完了した後にだけ解放する。
test.beforeAll(async ({ request }) => {
  const complete = await request.post('/api/v1/sessions/session-engineer/complete', {
    headers: { 'Idempotency-Key': `e2e-48-free-engineer-slot-${Date.now()}` },
  });
  // 既に解放済み（409）でも後続の start 確認は進められる。
  expect(complete.status()).toBeLessThan(500);
});

type FixtureRequest = Page['request'];

// fixture が作成した行を記録し、afterAll で共有ダッシュボードから除去する。
// （workflow.spec などが artifact kind ごとの strict locator を使うため、残留行は他 spec を壊す。）
const fixtureIds = {
  artifactVersionIds: [] as string[],
  taskIds: [] as string[],
};

test.afterAll(async () => {
  if (!fixtureIds.artifactVersionIds.length && !fixtureIds.taskIds.length) return;
  const databaseUrl = process.env.E2E_DATABASE_URL;
  if (!databaseUrl) return;
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const versions = await client.query(
      'SELECT artifact_id FROM artifact_versions WHERE id = ANY($1::text[])',
      [fixtureIds.artifactVersionIds],
    );
    const artifactIds = versions.rows.map((row) => row.artifact_id as string);
    // FK 順: 参照元 → 参照先。sessions は残し task_id / input_artifact_version_id の FK だけ外す。
    await client.query('DELETE FROM task_reviews WHERE task_id = ANY($1::text[])', [fixtureIds.taskIds]);
    await client.query(
      'DELETE FROM task_dependencies WHERE task_id = ANY($1::text[]) OR depends_on_task_id = ANY($1::text[])',
      [fixtureIds.taskIds],
    );
    await client.query('DELETE FROM artifact_decisions WHERE artifact_version_id = ANY($1::text[])', [
      fixtureIds.artifactVersionIds,
    ]);
    await client.query(
      'DELETE FROM outbox WHERE command_id IN (SELECT id FROM commands WHERE task_id = ANY($1::text[]))',
      [fixtureIds.taskIds],
    );
    await client.query('DELETE FROM commands WHERE task_id = ANY($1::text[])', [fixtureIds.taskIds]);
    await client.query('UPDATE sessions SET task_id = NULL WHERE task_id = ANY($1::text[])', [fixtureIds.taskIds]);
    await client.query(
      'UPDATE sessions SET input_artifact_version_id = NULL WHERE input_artifact_version_id = ANY($1::text[])',
      [fixtureIds.artifactVersionIds],
    );
    await client.query('DELETE FROM tasks WHERE id = ANY($1::text[])', [fixtureIds.taskIds]);
    await client.query('DELETE FROM artifact_versions WHERE id = ANY($1::text[])', [
      fixtureIds.artifactVersionIds,
    ]);
    await client.query('DELETE FROM artifacts WHERE id = ANY($1::text[])', [artifactIds]);
  } finally {
    await client.end();
  }
});

// fixture（API のみ、モック認証）で queued の engineer タスクを作る。
async function createQueuedEngineerTask(request: FixtureRequest, suffix: string): Promise<string> {
  const messages = await request.post('/api/v1/executive/messages', {
    data: {
      goal: `E2E #48 Phase 1 (${suffix}): IdP 利用許可の受入確認`,
      constraints: 'E2E 環境での検証が目的',
    },
    headers: { 'Idempotency-Key': `e2e-48-msg-${suffix}-${Date.now()}` },
  });
  expect(messages.ok()).toBeTruthy();
  const plan = (await messages.json()) as { planVersionId: string; businessRequirementVersionId: string };
  fixtureIds.artifactVersionIds.push(plan.planVersionId, plan.businessRequirementVersionId);

  for (const versionId of [plan.planVersionId, plan.businessRequirementVersionId]) {
    const decision = await request.post(`/api/v1/artifact-versions/${versionId}/decisions`, {
      data: { decision: 'approve' },
      headers: { 'Idempotency-Key': `e2e-48-approve-${versionId}` },
    });
    expect(decision.ok()).toBeTruthy();
  }

  const deriveRequirement = await request.post(
    `/api/v1/artifact-versions/${plan.businessRequirementVersionId}/derive`,
    {
      data: { target: 'development_requirement' },
      headers: { 'Idempotency-Key': `e2e-48-derive-req-${suffix}` },
    },
  );
  expect(deriveRequirement.ok()).toBeTruthy();
  const requirement = (await deriveRequirement.json()) as { versionId: string };
  fixtureIds.artifactVersionIds.push(requirement.versionId);

  const approveRequirement = await request.post(
    `/api/v1/artifact-versions/${requirement.versionId}/decisions`,
    {
      data: { decision: 'approve' },
      headers: { 'Idempotency-Key': `e2e-48-approve-req-${requirement.versionId}` },
    },
  );
  expect(approveRequirement.ok()).toBeTruthy();

  const deriveTasks = await request.post(`/api/v1/artifact-versions/${requirement.versionId}/derive`, {
    data: { target: 'tasks' },
    headers: { 'Idempotency-Key': `e2e-48-derive-tasks-${suffix}` },
  });
  expect(deriveTasks.ok()).toBeTruthy();
  const tasks = (await deriveTasks.json()) as { taskIds: string[] };
  fixtureIds.taskIds.push(...tasks.taskIds);
  return tasks.taskIds[0] ?? '';
}

// Cookie を注入したブラウザで偽 IdP ログインを完了させ、session Cookie を得るページを返す。
async function loginWithFakeIdp(
  browser: Browser,
  userPrincipalName: string,
  groups: string[] | undefined,
): Promise<{ context: Awaited<ReturnType<Browser['newContext']>>; page: Page }> {
  const context = await browser.newContext();
  await context.addCookies([
    { name: IDP_USER_COOKIE, value: userPrincipalName, domain: '127.0.0.1', path: '/' },
    ...(groups === undefined
      ? []
      : [{ name: IDP_GROUPS_COOKIE, value: groups.join(','), domain: '127.0.0.1', path: '/' }]),
  ]);
  const page = await context.newPage();
  // /api/v1/auth/oidc/start → 偽 IdP /authorize → callback → session Cookie 設定 → / へリダイレクト。
  await page.goto('/api/v1/auth/oidc/start');
  await expect(page).not.toHaveURL(/\/api\/v1\/auth\/oidc/);
  return { context, page };
}

test('未マップの IdP グループのユーザーは start が拒否される (#48)', async ({ browser }) => {
  const setup = await browser.newPage();
  const taskId = await createQueuedEngineerTask(setup.request, `unmapped-${Date.now()}`);
  await setup.context().close();
  expect(taskId).toBeTruthy();

  const { context, page } = await loginWithFakeIdp(browser, 'outsider@example.test', ['RMG_Guests']);
  const start = await page.request.post(`/api/v1/tasks/${taskId}/start`, {
    headers: { 'Idempotency-Key': `e2e-48-start-unmapped-${taskId}` },
  });
  expect(start.status()).toBe(403);
  await expect(start.json()).resolves.toMatchObject({ reason: 'no_group_mapping' });

  // 拒否は監査台帳にも残る（fail-closed の証拠）。
  await expect.poll(async () => {
    const events = await page.request.get('/api/v1/audit-events?limit=100');
    if (!events.ok()) return 'unavailable';
    const body = (await events.json()) as { events: Array<{ action: string; targetId: string; details: { reason?: string } }> };
    return body.events.some((e) => e.action === 'llm_permission_denied' && e.targetId === taskId && e.details.reason === 'no_group_mapping')
      ? 'yes' : 'no';
  }, { timeout: 10000 }).toBe('yes');
  await context.close();
});

test('groups クレームを持たない IdP アイデンティティは start が拒否される (#48)', async ({ browser }) => {
  const setup = await browser.newPage();
  const taskId = await createQueuedEngineerTask(setup.request, `nogroups-${Date.now()}`);
  await setup.context().close();
  expect(taskId).toBeTruthy();

  const { context, page } = await loginWithFakeIdp(browser, 'nogroups@example.test', undefined);
  const start = await page.request.post(`/api/v1/tasks/${taskId}/start`, {
    headers: { 'Idempotency-Key': `e2e-48-start-nogroups-${taskId}` },
  });
  expect(start.status()).toBe(403);
  await expect(start.json()).resolves.toMatchObject({ reason: 'no_idp_identity' });

  await expect.poll(async () => {
    const events = await page.request.get('/api/v1/audit-events?limit=100');
    if (!events.ok()) return 'unavailable';
    const body = (await events.json()) as { events: Array<{ action: string; targetId: string; details: { reason?: string } }> };
    return body.events.some((e) => e.action === 'llm_permission_denied' && e.targetId === taskId && e.details.reason === 'no_idp_identity')
      ? 'yes' : 'no';
  }, { timeout: 10000 }).toBe('yes');
  await context.close();
});

test('許可ロール・許可済み provider の OIDC ユーザーは start が受け入れられる (#48)', async ({ browser }) => {
  const setup = await browser.newPage();
  const taskId = await createQueuedEngineerTask(setup.request, `allow-${Date.now()}`);
  await setup.context().close();
  expect(taskId).toBeTruthy();

  // RMG_Waritsu_admin はシードで admin にマッピングされ、admin×mock の許可がある。
  const { context, page } = await loginWithFakeIdp(browser, 'waritsu.admin@example.test', ['RMG_Waritsu_admin', 'RMG_Waritsu_engineers']);
  const start = await page.request.post(`/api/v1/tasks/${taskId}/start`, {
    headers: { 'Idempotency-Key': `e2e-48-start-allow-${taskId}` },
  });
  expect(start.status()).toBe(202);
  const started = (await start.json()) as { state: string; sessionId: string; slotNumber: number };
  expect(started.state).toBe('starting');
  expect(started.slotNumber).toBe(ENGINEER_SLOT);
  expect(started.sessionId).toBeTruthy();

  // 許可評価のスナップショットが監査に残る。
  await expect.poll(async () => {
    const events = await page.request.get('/api/v1/audit-events?limit=100');
    if (!events.ok()) return 'unavailable';
    const body = (await events.json()) as { events: Array<{ action: string; targetId: string; details: { llmPermissionRole?: string } }> };
    return body.events.some((e) => e.action === 'mock_task_start_requested' && e.targetId === taskId && e.details.llmPermissionRole === 'admin')
      ? 'yes' : 'no';
  }, { timeout: 10000 }).toBe('yes');

  // engineer スロットは 1 つだけ。後続 spec に影響しないよう枠を解放して完了を待つ。
  const complete = await page.request.post(`/api/v1/sessions/${started.sessionId}/complete`, {
    headers: { 'Idempotency-Key': `e2e-48-complete-${started.sessionId}` },
  });
  expect(complete.status()).toBeLessThan(300);
  await expect.poll(async () => {
    const dashboard = await page.request.get('/api/v1/dashboard');
    if (!dashboard.ok()) return 'unavailable';
    const body = (await dashboard.json()) as { slots: Array<{ slotNumber: number; session: unknown }> };
    const engineer = body.slots.find((s) => s.slotNumber === ENGINEER_SLOT);
    return engineer && engineer.session == null ? 'free' : 'busy';
  }, { timeout: 30000 }).toBe('free');
  await context.close();
});
