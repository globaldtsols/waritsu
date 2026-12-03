import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

// AT29（Issue #62・HR14-01）: 標準 UI 非依存の正式受け入れテスト（モックレベル）。
// ブラウザも UI コンポーネントも経由せず、API ハンドルへの直接呼び出しだけで
// UC01（目標→承認→分解→実行→独立検証→完了承認）と UC02（提案→ピン留め→
// 人間承認→実行→照合）が完走すること、および UI 制御を改変した直接呼び出しに
// 同じ Server-side Governance が適用されることを検証する。
// 「Optional Integrations をすべて無効化」の常時条件（外部統合 credentials 未設定・
// mode=mock）も本スクリプト内で明示的にアサートする。

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;

// ローカルランタイムが接続し得る Optional Integration の環境変数は prefix で走査する
// （手维护リストだと新設変数の漏れが恒真になる・EE 指摘 minor）。
const OPTIONAL_INTEGRATION_ENV_PREFIXES = ['AGENTSTACK_STRATA_'] as const;

async function main() {
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required');
  const databaseName = `agentstack_acceptance_${process.pid}`;
  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = '/postgres';
  const testUrl = new URL(sourceUrl);
  testUrl.pathname = `/${databaseName}`;
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  await admin.end();
  process.env.DATABASE_URL = testUrl.toString();
  // 非承認者（operator）Cookie を発行して権限ゲートを検証する。secret は呼び出し時に読まれる。
  process.env.AGENTSTACK_SESSION_SECRET = 'acceptance-check-session-secret-0123456789ab';

  const { pool, query } = await import('../src/server/db');
  try {
    await run(query);
    console.log('AT29 acceptance checks passed: UC01/UC02 ran end-to-end via API only, direct API calls hit the same server-side Governance (role, idempotency, version, tool registry, argument schema), all Optional Integrations disabled (mode=mock).');
  } finally {
    await pool.end();
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await cleanup.end();
  }
}

async function run(query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[] }>) {
  const { processOne } = await import('../worker/process');
  const { signSession, SESSION_COOKIE_NAME } = await import('../src/server/auth');
  const routes = {
    executive: (await import('../src/app/api/v1/executive/messages/route')).POST,
    decide: (await import('../src/app/api/v1/artifact-versions/[id]/decisions/route')).POST,
    derive: (await import('../src/app/api/v1/artifact-versions/[id]/derive/route')).POST,
    dependencies: (await import('../src/app/api/v1/tasks/[id]/dependencies/route')).POST,
    start: (await import('../src/app/api/v1/tasks/[id]/start/route')).POST,
    review: (await import('../src/app/api/v1/tasks/[id]/reviews/route')).POST,
    complete: (await import('../src/app/api/v1/sessions/[id]/complete/route')).POST,
    toolCalls: (await import('../src/app/api/v1/sessions/[id]/tool-calls/route')).POST,
    interactionDecision: (await import('../src/app/api/v1/interactions/[id]/decisions/route')).POST,
    dashboard: (await import('../src/app/api/v1/dashboard/route')).GET,
  };

  async function call(handler: Handler | ((request: Request) => Promise<Response>), id: string, body: object, key = randomUUID()) {
    const request = new Request('http://localhost/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    const response = await (handler as Handler)(request, { params: Promise.resolve({ id }) });
    return { status: response.status, body: await response.json() };
  }
  // ヘッダを操作した直接呼び出し（UI が作らないリクエストの模倣）。
  async function direct(handler: Handler | ((request: Request) => Promise<Response>), id: string, body: object, headers: Record<string, string>) {
    const request = new Request('http://localhost/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const response = await (handler as Handler)(request, { params: Promise.resolve({ id }) });
    return { status: response.status, body: await response.json() };
  }
  async function drain() {
    while (await processOne()) { /* process all pending mock commands */ }
  }
  const one = async (text: string, values?: unknown[]) => (await query(text, values)).rows[0];
  async function dashboard() {
    const response = await routes.dashboard(new Request('http://localhost/api/v1/dashboard'));
    return { status: response.status, body: await response.json() as any };
  }
  const dashboardToolCall = async (id: string) => {
    const body = (await dashboard()).body;
    return (body.toolCalls as any[]).find((item) => item.id === id);
  };

  // ---- 0. Optional Integrations がすべて無効であることの受入条件 ----
  const leakedIntegrationKeys = Object.keys(process.env).filter((key) =>
    OPTIONAL_INTEGRATION_ENV_PREFIXES.some((prefix) => key.startsWith(prefix)));
  assert.deepEqual(leakedIntegrationKeys, [],
    'AT29 runs with all Optional Integrations disabled (no AGENTSTACK_STRATA_* env may be set)');
  assert.notEqual(process.env.AGENTSTACK_ENABLE_TEST_HOOKS, '1',
    'AT29 must not run with test hooks enabled');
  const dash0 = await dashboard();
  assert.equal(dash0.status, 200);
  assert.equal(dash0.body.mode, 'mock', 'the Local Runtime runs in mock mode with no external integration configured');

  // ---- 1. UC01: 目標→計画/業務要求→人間承認→開発要求→タスク分解 ----
  const draft = await call(routes.executive, '', { goal: 'AT29 受け入れ: API だけで問い合わせ対応フローを改善する', constraints: 'モックデータのみ' });
  assert.equal(draft.status, 201, 'UC01 goal can be submitted via API without the Standard UI');
  const { planVersionId, businessRequirementVersionId } = draft.body;
  assert.equal((await call(routes.decide, businessRequirementVersionId, { decision: 'approve' })).status, 409, 'downstream cannot be approved before upstream');
  assert.equal((await call(routes.decide, planVersionId, { decision: 'approve' })).status, 201);
  assert.equal((await call(routes.decide, businessRequirementVersionId, { decision: 'approve' })).status, 201);

  const requirement = await call(routes.derive, businessRequirementVersionId, { target: 'development_requirement' });
  assert.equal(requirement.status, 201);
  const requirementVersionId = requirement.body.versionId as string;
  assert.equal((await call(routes.derive, requirementVersionId, { target: 'tasks' })).status, 409, 'unapproved requirements cannot create tasks');
  assert.equal((await call(routes.decide, requirementVersionId, { decision: 'approve' })).status, 201);
  const planned = await call(routes.derive, requirementVersionId, { target: 'tasks' });
  assert.equal(planned.status, 201);
  const [implementationId, verificationId] = planned.body.taskIds as string[];
  assert.equal((await call(routes.dependencies, implementationId, { dependsOnTaskId: verificationId })).status, 409, 'dependency cycles are rejected');
  assert.equal((await call(routes.start, verificationId, {})).status, 409, 'independent verification cannot start before its dependency completes');

  // シード済みの session-engineer を完了させて engineer 役割枠を空ける（PDM 予約も解放）。
  await query("UPDATE slot_reservations SET released_at = NOW() WHERE session_id = 'session-pdm' AND released_at IS NULL");
  assert.equal((await call(routes.start, implementationId, {})).body.state, 'queued', 'the busy engineer slot keeps the task queued');
  assert.equal((await call(routes.complete, 'session-engineer', { reason: 'AT29 受け入れ準備: engineer 役割枠を解放' })).status, 202);
  await drain();
  const started = await call(routes.start, implementationId, {});
  assert.equal(started.status, 202);
  assert.equal(started.body.slotNumber, 4, 'the implementation task is assigned to the engineer role slot');
  await drain();
  const sessionId = started.body.sessionId as string;
  assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'running', 'the implementation session runs via API-only orchestration');

  // ---- 2. UC02: 実行対象・引数のピン留め→人間承認→実行→照合 ----
  // UI が用意しない制御での直接呼び出しにも Server-side Governance が適用されること。
  assert.equal((await call(routes.toolCalls, sessionId, { toolName: 'shell_exec', arguments: {} })).status, 403, 'unregistered tools are rejected regardless of UI controls');
  assert.equal((await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-999', status: 'open' } })).status, 422, 'targets outside the mock ledger are rejected');
  assert.equal((await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-101', status: 'open', unexpectedArg: 'x' } })).status, 422, 'unexpected arguments are rejected by the pinned schema');
  assert.equal((await direct(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-101', status: 'open' } }, {})).status, 422, 'Idempotency-Key is mandatory even for direct API calls');

  const proposalKey = randomUUID();
  const proposal = await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-101', status: 'in_progress', comment: 'AT29: 更新後に読み直して照合' } }, proposalKey);
  assert.equal(proposal.status, 201, 'UC02 tool proposal via API alone is accepted');
  assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'waiting_approval', 'execution is held for human approval');
  const pinned = await dashboardToolCall(proposal.body.toolCallId);
  assert.ok(pinned, 'the proposed call is visible through the API-level readback');
  assert.equal(pinned.actionDigest, (await one('SELECT action_digest FROM tool_calls WHERE id = $1', [proposal.body.toolCallId])).action_digest, 'the action digest pinned at proposal time is the one the API reports');
  assert.match(pinned.actionDigest, /^[0-9a-f]{64}$/, 'the digest is the pinned sha256 of target+arguments');

  const operatorToken = signSession({ id: 'operator-at29', role: 'operator' });
  assert.equal((await direct(routes.interactionDecision, proposal.body.interactionId, { expectedVersion: 1, decision: 'allow' }, { Cookie: `${SESSION_COOKIE_NAME}=${operatorToken}` })).status, 403, 'non-approvers cannot approve via direct API call');
  assert.equal((await direct(routes.interactionDecision, proposal.body.interactionId, { expectedVersion: 1, decision: 'allow' }, {})).status, 422, 'approval requires an Idempotency-Key');
  assert.equal((await call(routes.interactionDecision, proposal.body.interactionId, { expectedVersion: 99, decision: 'allow' })).status, 409, 'stale expectedVersion is rejected');

  assert.equal((await call(routes.interactionDecision, proposal.body.interactionId, { expectedVersion: 1, decision: 'allow' }, proposalKey)).status, 202, 'allow is queued idempotently');
  assert.equal((await call(routes.interactionDecision, proposal.body.interactionId, { expectedVersion: 1, decision: 'deny' }, proposalKey)).status, 409, 'replaying the approval key with a different payload is rejected');
  await drain();
  assert.equal((await one('SELECT state FROM tool_calls WHERE id = $1', [proposal.body.toolCallId])).state, 'succeeded');
  // 照合: 対象システム（モック台帳）の読み直し。HR6 の「書き込み後の読み直し」相当。
  const ticket = await one("SELECT status FROM mock_tickets WHERE ticket_id = 'DEMO-101'");
  assert.equal(ticket.status, 'in_progress', 'the pinned target/arguments were executed exactly, verified by re-reading the target system');
  const reconciled = await dashboardToolCall(proposal.body.toolCallId);
  assert.equal(reconciled?.state, 'succeeded', 'the API-level readback confirms the succeeded state');

  // ---- 3. UC01 後工程: 完了→人間レビュー→独立検証→完了承認 ----
  assert.equal((await call(routes.complete, sessionId, { reason: 'AT29: 実装セッション完了' })).status, 202);
  await drain();
  assert.equal((await one('SELECT status FROM tasks WHERE id = $1', [implementationId])).status, 'review_pending');
  assert.equal((await call(routes.review, implementationId, { result: 'pass', evidence: 'AT29: API だけで実装が完了していることを確認' })).status, 201);
  assert.equal((await one('SELECT status FROM tasks WHERE id = $1', [implementationId])).status, 'completed');

  const verifyStart = await call(routes.start, verificationId, {});
  assert.equal(verifyStart.status, 202, 'independent verification starts once its dependency is completed');
  await drain();
  const verifySessionId = verifyStart.body.sessionId as string;
  assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [verifySessionId])).state, 'running');
  assert.equal((await call(routes.complete, verifySessionId, { reason: 'AT29: 独立検証完了' })).status, 202);
  await drain();
  assert.equal((await call(routes.review, verificationId, { result: 'pass', evidence: 'AT29: 独立検証による完了承認' })).status, 201);
  assert.equal((await one('SELECT status FROM tasks WHERE id = $1', [verificationId])).status, 'completed', 'UC01 ends with human completion approval, all through the API');

  // ---- 4. 完了後の状態（標準 UI は一切関与していない） ----
  const dashEnd = await dashboard();
  assert.equal(dashEnd.body.mode, 'mock');
  assert.equal((await one("SELECT COUNT(*)::int AS n FROM sessions WHERE id = ANY($1) AND state = 'completed'", [[sessionId, verifySessionId]])).n, 2, 'the run\'s sessions completed, releasing their role slots');
}

void main();
