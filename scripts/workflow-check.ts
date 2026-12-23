// AI レビュワー指名ゲートの実測用検証 PR（#153）で用いた非 docs 変更の確認用コメント。
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;

async function main() {
  // §9: outcome_unknown フォールト注入は test hook ゲート制。本チェックは test 専用 DB で動く。
  process.env.AGENTSTACK_ENABLE_TEST_HOOKS = '1';
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required');
  const databaseName = `agentstack_workflow_${process.pid}`;
  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = '/postgres';
  const testUrl = new URL(sourceUrl);
  testUrl.pathname = `/${databaseName}`;
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  await admin.end();
  process.env.DATABASE_URL = testUrl.toString();

  const { pool, query } = await import('../src/server/db');
  try {
    await run(query);
    console.log('Workflow checks passed: artifact approvals, upstream blocking, task dependencies/cycles, review separation, pinned definitions, approved tool digest, approval revocation (HR13), expired-approval consumption refusal (FI-L09), per-definition approval TTL (FI-L09d), admin approval-TTL settings with workspace override and fail-fast on corrupt rows (Issue #116), outcome_unknown reconciliation, tool limits, queued reasons, missing-definition guard, and P09 fallback audit.');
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
  const routes = {
    executive: (await import('../src/app/api/v1/executive/messages/route')).POST,
    versions: (await import('../src/app/api/v1/artifacts/[id]/versions/route')).POST,
    decide: (await import('../src/app/api/v1/artifact-versions/[id]/decisions/route')).POST,
    derive: (await import('../src/app/api/v1/artifact-versions/[id]/derive/route')).POST,
    dependencies: (await import('../src/app/api/v1/tasks/[id]/dependencies/route')).POST,
    start: (await import('../src/app/api/v1/tasks/[id]/start/route')).POST,
    review: (await import('../src/app/api/v1/tasks/[id]/reviews/route')).POST,
    complete: (await import('../src/app/api/v1/sessions/[id]/complete/route')).POST,
    toolCalls: (await import('../src/app/api/v1/sessions/[id]/tool-calls/route')).POST,
    answer: (await import('../src/app/api/v1/interactions/[id]/answers/route')).POST,
    interactionDecision: (await import('../src/app/api/v1/interactions/[id]/decisions/route')).POST,
    reconcile: (await import('../src/app/api/v1/tool-calls/[id]/reconcile/route')).POST,
    revoke: (await import('../src/app/api/v1/approvals/[id]/revocations/route')).POST,
    dashboard: (await import('../src/app/api/v1/dashboard/route')).GET,
    defineAgent: (await import('../src/app/api/v1/agent-definitions/route')).POST,
    activate: (await import('../src/app/api/v1/agent-definitions/[id]/activate/route')).POST,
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
  async function drain() {
    while (await processOne()) { /* process all pending mock commands */ }
  }
  const one = async (text: string, values?: unknown[]) => (await query(text, values)).rows[0];

  const draftKey = randomUUID();
  assert.equal((await call(routes.review, 'task-acceptance', { result: 'pass', evidence: 'early' })).status, 409, 'tasks with unreleased sessions cannot be reviewed');
  assert.equal((await call(routes.executive, '', { goal: 'あ'.repeat(3994), constraints: '' })).status, 422, 'goals leave room for generated prefixes');
  assert.equal((await call(routes.executive, '', { goal: '上限確認', constraints: 'あ'.repeat(997) })).status, 422, 'constraints leave room for generated prefixes');
  const draft = await call(routes.executive, '', { goal: '問い合わせ対応フローを改善する', constraints: 'デモデータのみ' }, draftKey);
  assert.equal(draft.status, 201);
  const replay = await call(routes.executive, '', { goal: '問い合わせ対応フローを改善する', constraints: 'デモデータのみ' }, draftKey);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.planVersionId, draft.body.planVersionId, 'idempotent replay returns the same drafts');
  assert.equal((await call(routes.executive, '', { goal: '別の目標' }, draftKey)).status, 409);

  const { planVersionId, businessRequirementVersionId } = draft.body;
  assert.equal((await call(routes.decide, businessRequirementVersionId, { decision: 'approve' })).status, 409, 'downstream cannot be approved before upstream');
  assert.equal((await call(routes.derive, businessRequirementVersionId, { target: 'development_requirement' })).status, 409, 'drafts cannot be derived from');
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
  assert.equal((await call(routes.start, verificationId, {})).status, 409, 'tasks with incomplete dependencies cannot start');

  // 役割枠が空きなのに塞がっているケースを分けるため、PDM のシード予約だけを一時解放する。
  await query("UPDATE slot_reservations SET released_at = NOW() WHERE session_id = 'session-pdm' AND released_at IS NULL");
  const queued = await call(routes.start, implementationId, {});
  assert.equal(queued.body.state, 'queued', 'the engineer slot is busy, so the task stays queued');
  assert.equal(queued.body.reason, 'role_slot_busy_or_locked', 'a busy role slot is reported separately from a full pool');
  const staleQuestion = await one("SELECT id, version FROM interaction_requests WHERE session_id = 'session-engineer' AND state = 'open' LIMIT 1");
  assert.ok(staleQuestion, 'seeded engineer question exists');
  assert.equal((await call(routes.complete, 'session-engineer', {})).status, 202);
  await drain();
  assert.equal((await one('SELECT state FROM interaction_requests WHERE id = $1', [staleQuestion.id])).state, 'cancelled', 'completion cancels open requests');
  assert.equal((await call(routes.answer, staleQuestion.id, { expectedVersion: Number(staleQuestion.version), answer: 'stale' })).status, 409, 'released sessions cannot be revived by answers');
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-engineer'")).state, 'completed');
  const started = await call(routes.start, implementationId, {});
  assert.equal(started.status, 202);
  assert.equal(started.body.slotNumber, 4, 'the task is assigned to the engineer role slot');
  await drain();
  const sessionId = started.body.sessionId as string;
  const session = await one('SELECT state, agent_definition_version_id, input_artifact_version_id, model FROM sessions WHERE id = $1', [sessionId]);
  assert.deepEqual([session.state, session.agent_definition_version_id, session.input_artifact_version_id, session.model],
    ['running', 'agentdef-engineer-v2', requirementVersionId, 'mock-model-v1']);

  const definition = await call(routes.defineAgent, '', { role: 'engineer', instructions: 'デモ v2', model: 'mock-model-v2', allowedTools: ['mock_ticket_update'], maxToolCalls: 1 });
  assert.equal(definition.status, 201);
  assert.equal((await call(routes.activate, definition.body.id, {})).status, 201);
  assert.equal((await one('SELECT agent_definition_version_id FROM sessions WHERE id = $1', [sessionId])).agent_definition_version_id, 'agentdef-engineer-v2', 'activation does not replace the pinned running definition');

  // QA R3: 契約レベルの role 導出テストだけでは API ルート→DB の work_type 配線と
  // drafted 監査の詳細は証明されない（engineer は列既定値と一致してしまい無検証になる）。
  // INSERT→SELECT 読み返しと監査 details をここで押さえる。
  const engWork = await one('SELECT work_type FROM agent_definition_versions WHERE id = $1', [definition.body.id]);
  assert.equal(engWork.work_type, 'code_development', 'defineAgent persists the role-derived work_type (engineer)');
  // QA #81: approvalTtlMinutes 未指定時はルートが既定 240 を明示 INSERT する（?? 句の除去を無音で通さない）。
  assert.equal((await one('SELECT approval_ttl_minutes::int AS ttl FROM agent_definition_versions WHERE id = $1', [definition.body.id])).ttl, 240, 'defineAgent defaults approvalTtlMinutes to 240 when omitted');
  const engDraftAudit = await one("SELECT details FROM audit_events WHERE action = 'agent_definition_drafted' AND target_id = $1", [definition.body.id]);
  assert.deepEqual([engDraftAudit.details.maxToolCalls, engDraftAudit.details.workType], [1, 'code_development'], 'drafted audit records approval-relevant maxToolCalls and workType');
  // 非 engineer は列既定値（code_development）と導出値が diverge する唯一の方向。永続化を固定する。
  const pmDef = await call(routes.defineAgent, '', { role: 'pm', instructions: 'デモ pm v2', model: 'mock-model-v2', allowedTools: ['mock_ticket_update'], maxToolCalls: 3 });
  assert.equal(pmDef.status, 201);
  const pmWork = await one('SELECT work_type FROM agent_definition_versions WHERE id = $1', [pmDef.body.id]);
  assert.equal(pmWork.work_type, 'non_code_development', 'non-engineer draft persists the derived non_code_development (diverges from column default)');
  const pmDraftAudit = await one("SELECT details FROM audit_events WHERE action = 'agent_definition_drafted' AND target_id = $1", [pmDef.body.id]);
  assert.equal(pmDraftAudit.details.workType, 'non_code_development', 'pm drafted audit carries the derived workType');

  const ticketArgs = { ticketId: 'DEMO-101', status: 'in_progress', comment: '着手' };
  assert.equal((await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-999', status: 'done' } })).status, 422, 'missing tool targets are rejected');
  assert.equal((await call(routes.toolCalls, sessionId, { toolName: 'shell_exec', arguments: {} })).status, 403, 'unregistered tools are rejected');
  assert.equal((await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ...ticketArgs, url: 'https://example.com' } })).status, 422, 'unexpected tool arguments are rejected');
  const proposal = await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: ticketArgs });
  assert.equal(proposal.status, 201);
  assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'waiting_approval');
  assert.equal((await one("SELECT status FROM mock_tickets WHERE ticket_id = 'DEMO-101'")).status, 'open', 'no side effect before approval');
  assert.equal((await call(routes.interactionDecision, proposal.body.interactionId, { expectedVersion: 1, decision: 'allow' })).status, 202);
  await drain();
  assert.equal((await one('SELECT state FROM tool_calls WHERE id = $1', [proposal.body.toolCallId])).state, 'succeeded');
  assert.equal((await one("SELECT status FROM mock_tickets WHERE ticket_id = 'DEMO-101'")).status, 'in_progress');
  assert.equal((await call(routes.interactionDecision, proposal.body.interactionId, { expectedVersion: 1, decision: 'allow' })).status, 409, 'approval cannot be reused');

  // FI-L09d（Issue #81 / P12）: 承認失効はピン中定義版の TTL（既定 240 分）で DB 時計基準。
  // tool_approvals.expires_at は決定時点＋TTL で再計算され、interaction の回答期限と別寿命。
  const proposalWindow = Number((await one(
    "SELECT EXTRACT(EPOCH FROM (expires_at - clock_timestamp())) / 60 AS mins FROM interaction_requests WHERE id = $1",
    [proposal.body.interactionId],
  )).mins);
  assert.ok(proposalWindow > 235 && proposalWindow <= 240, `permission interaction expires at the pinned definition TTL (default 240m): ${proposalWindow}`);
  const approvalWindow = await one(
    `SELECT ta.expires_at > ir.expires_at AS outlives_interaction,
            EXTRACT(EPOCH FROM (ta.expires_at - clock_timestamp())) / 60 AS mins
     FROM tool_approvals ta JOIN interaction_requests ir ON ir.id = ta.interaction_id
     WHERE ta.tool_call_id = $1`,
    [proposal.body.toolCallId],
  );
  assert.ok(approvalWindow.outlives_interaction, 'tool_approvals expiry is separate from the interaction deadline');
  assert.ok(approvalWindow.mins > 235 && approvalWindow.mins <= 240, `tool_approvals expiry is decision time + pinned TTL (default 240m): ${approvalWindow.mins}`);

  // TTL は定義版で上書き可能（Issue #81）: ピン中定義を 30 分に変えると提案 interact も 30 分窓。
  await query('UPDATE agent_definition_versions SET approval_ttl_minutes = 30 WHERE id = (SELECT agent_definition_version_id FROM sessions WHERE id = $1)', [sessionId]);
  const ttlOverride = await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ...ticketArgs, comment: 'TTL 上書き検証' } });
  assert.equal(ttlOverride.status, 201);
  const overrideWindow = Number((await one(
    "SELECT EXTRACT(EPOCH FROM (expires_at - clock_timestamp())) / 60 AS mins FROM interaction_requests WHERE id = $1",
    [ttlOverride.body.interactionId],
  )).mins);
  assert.ok(overrideWindow > 25 && overrideWindow <= 30, `per-definition TTL override applies: ${overrideWindow}`);
  await call(routes.interactionDecision, ttlOverride.body.interactionId, { expectedVersion: 1, decision: 'allow' });
  await drain();
  assert.equal((await one('SELECT state FROM tool_calls WHERE id = $1', [ttlOverride.body.toolCallId])).state, 'succeeded');
  await query('UPDATE agent_definition_versions SET approval_ttl_minutes = 240 WHERE id = (SELECT agent_definition_version_id FROM sessions WHERE id = $1)', [sessionId]);

  // QA #81-1: defineAgent API の書き込み経路（TTL の API→DB 配線と drafted 監査の記録値）。
  // FI-L09d 本体は SQL 直接 UPDATE で上書きを検証しているため、API 側はここで押さえる。
  const ttlDef = await call(routes.defineAgent, '', { role: 'engineer', instructions: 'TTL API 書き込み検証', model: 'mock-model-v2', allowedTools: ['mock_ticket_update'], maxToolCalls: 0, approvalTtlMinutes: 30 });
  assert.equal(ttlDef.status, 201);
  assert.equal((await one('SELECT approval_ttl_minutes::int AS ttl FROM agent_definition_versions WHERE id = $1', [ttlDef.body.id])).ttl, 30, 'defineAgent persists approvalTtlMinutes');
  const ttlDraftAudit = await one("SELECT details FROM audit_events WHERE action = 'agent_definition_drafted' AND target_id = $1", [ttlDef.body.id]);
  assert.equal(ttlDraftAudit.details.approvalTtlMinutes, 30, 'drafted audit records the effective approvalTtlMinutes');

  // QA #81-2: 期限済み interaction の拒否は DB 時計基準で permission（decisions）と
  // question（answers）の両経路とも 410。seed せず一時的に作り、検証後に削除する。
  const expiredPermissionId = `request-ttl-expired-p-${randomUUID()}`;
  const expiredQuestionId = `request-ttl-expired-q-${randomUUID()}`;
  await query(
    `INSERT INTO interaction_requests (id, session_id, kind, title, prompt, options, state, version, expires_at)
     VALUES ($1, $2, 'permission', '期限切れ permission', '期限切れ検証', '[]'::jsonb, 'open', 1, clock_timestamp() - interval '1 minute'),
            ($3, $2, 'question', '期限切れ question', '期限切れ検証', '[]'::jsonb, 'open', 1, clock_timestamp() - interval '1 minute')`,
    [expiredPermissionId, sessionId, expiredQuestionId],
  );
  assert.equal((await call(routes.interactionDecision, expiredPermissionId, { expectedVersion: 1, decision: 'allow' })).status, 410, '期限切れ permission interaction の判定は 410');
  assert.equal((await call(routes.answer, expiredQuestionId, { expectedVersion: 1, answer: '期限切れ' })).status, 410, '期限切れ question interaction の回答は 410');
  await query('DELETE FROM interaction_requests WHERE id = ANY($1::text[])', [[expiredPermissionId, expiredQuestionId]]);

  const unknown = await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-102', status: 'done' }, faultInjection: 'outcome_unknown' });
  assert.equal(unknown.status, 201, JSON.stringify(unknown.body));
  await call(routes.interactionDecision, unknown.body.interactionId, { expectedVersion: 1, decision: 'allow' });
  await drain();
  assert.equal((await one('SELECT state FROM tool_calls WHERE id = $1', [unknown.body.toolCallId])).state, 'outcome_unknown');
  assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'unknown');
  assert.equal((await one('SELECT COUNT(*)::int AS count FROM slot_reservations WHERE session_id = $1 AND released_at IS NULL', [sessionId])).count, 1, 'unknown keeps the reservation');
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM outbox WHERE status = 'pending'")).count, 0, 'unknown outcomes are not retried automatically');
  assert.equal((await call(routes.complete, sessionId, {})).status, 409, 'unknown tool outcomes block completion until reconciliation');
  await query("UPDATE mock_tickets SET status = 'open', applied_by_tool_call = NULL WHERE ticket_id = 'DEMO-102'");
  const reconciled = await call(routes.reconcile, unknown.body.toolCallId, {});
  assert.equal(reconciled.body.state, 'succeeded', 'reconciliation uses the per-call receipt even after a later overwrite');
  assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'running');

  const tampered = await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-102', status: 'open' } });
  assert.equal(tampered.status, 201);
  await call(routes.interactionDecision, tampered.body.interactionId, { expectedVersion: 1, decision: 'allow' });
  await query(`UPDATE tool_calls SET arguments = '{"ticketId":"DEMO-101","status":"done","comment":""}'::jsonb WHERE id = $1`, [tampered.body.toolCallId]);
  await drain();
  assert.equal((await one('SELECT state FROM tool_calls WHERE id = $1', [tampered.body.toolCallId])).state, 'failed', 'changed arguments invalidate the approval');
  assert.equal((await one("SELECT status FROM mock_tickets WHERE ticket_id = 'DEMO-101'")).status, 'in_progress');
  assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'blocked');

  await query("UPDATE sessions SET state = 'running' WHERE id = $1", [sessionId]);
  // engineer v2（P13 承認値 Issue #68）は Tool 呼出し上限 5。既成の呼出し数から上限まで補い、
  // 次（上限超過）が拒否されることを確認する（定義ピン＝稼働中セッションは v2）。
  // 上限値はピン中の定義版から読み返す（ハードコードだと定義変更時にループが実上限と無関係になる）。
  const pinnedLimit = Number((await one(
    'SELECT d.max_tool_calls::int AS max FROM sessions s JOIN agent_definition_versions d ON d.id = s.agent_definition_version_id WHERE s.id = $1',
    [sessionId],
  )).max);
  assert.equal(pinnedLimit, 5, 'the pinned engineer v2 definition carries the approved limit of 5');
  const usedCalls = await one('SELECT COUNT(*)::int AS count FROM tool_calls WHERE session_id = $1', [sessionId]);
  assert.ok(Number(usedCalls.count) < pinnedLimit, 'precondition: used tool calls below the pinned limit so the within-limit branch actually runs');
  for (let i = Number(usedCalls.count); i < pinnedLimit; i += 1) {
    const extra = await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ...ticketArgs, comment: `P13 上限確認 ${i + 1}` } });
    assert.equal(extra.status, 201, 'tool call within the approved limit of 5 is accepted');
    assert.equal((await call(routes.interactionDecision, extra.body.interactionId, { expectedVersion: 1, decision: 'allow' })).status, 202);
    await drain();
    assert.equal((await one('SELECT state FROM tool_calls WHERE id = $1', [extra.body.toolCallId])).state, 'succeeded');
  }
  assert.equal((await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: ticketArgs })).status, 409, 'the pinned tool call limit (P13 approved: 5) is enforced');

  // HR13（Issue #61 / AT28）: 承認済み・実行前の Tool 実行を取り消しできる。
  // 上限検証は完了済みなので、以降の取り消し検証が続行できるよう上限を持ち上げる。
  // 12 = この時点の実使用 5（pinnedLimit=5 ループまで消費済み）+ 以降の同セッション成功提案 5（ワークスペース TTL オーバーライド検証を含む）
  // （revocable/denied/期限切れ取り消し/期限切れ。FI-L09 後の vanished は retrySessionId の別定義版で本上限の外）+ 余力 2。
  await query('UPDATE agent_definition_versions SET max_tool_calls = 12 WHERE id = (SELECT agent_definition_version_id FROM sessions WHERE id = $1)', [sessionId]);

  // Issue #116: 管理画面による承認 TTL 設定（admin_settings 'approval.ttl_minutes'）と
  // ワークスペース・オーバーライドの消費経路。監査は repo の audit_events に記録する
  // （Issue 本文の admin_audit_log は本 repo に存在しない; #69 と同じ運用）。
  // wsProposal はピン中の呼び出し上限 5 回のうち 1 回を消費するため、本ブロックは
  // P13 の上限検証（409 確認と 12 への持ち上げ）の後に配置している。
  const adminTtlRoute = await import('../src/app/api/v1/admin/settings/ttl/route');
  const ttlGetDefault = await adminTtlRoute.GET(new Request('http://localhost/api/v1/admin/settings/ttl'));
  assert.equal(ttlGetDefault.status, 200);
  const ttlDefault = (await ttlGetDefault.json()).settings;
  assert.equal(ttlDefault.minutes, 240, 'TTL 設定は未設定時に承認済み既定 240 分を返す');
  assert.equal(ttlDefault.source, 'default', '未設定時は source=default');
  for (const invalid of [0, 1441, 2.5, 'abc']) {
    const bad = await adminTtlRoute.PUT(new Request('http://localhost/api/v1/admin/settings/ttl', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approvalTtlMinutes: invalid }),
    }));
    assert.equal(bad.status, 422, `不正な TTL ${String(invalid)} は 422`);
  }
  const ttlPut = await adminTtlRoute.PUT(new Request('http://localhost/api/v1/admin/settings/ttl', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approvalTtlMinutes: 45 }),
  }));
  assert.equal(ttlPut.status, 200);
  assert.equal((await ttlPut.json()).settings.minutes, 45);
  const ttlAudit = await one("SELECT details FROM audit_events WHERE action = 'admin_ttl_settings_updated' AND target_id = 'ttl'");
  assert.equal(ttlAudit.details.approvalTtlMinutes, 45, 'TTL 変更が監査される');

  // オーバーライド消費: 提案 interact と tool_approvals の失効は定義版 (240) ではなく 45 分を使う。
  const wsProposal = await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ...ticketArgs, comment: 'ワークスペース TTL オーバーライド検証' } });
  assert.equal(wsProposal.status, 201);
  const wsWindow = Number((await one(
    'SELECT EXTRACT(EPOCH FROM (expires_at - clock_timestamp())) / 60 AS mins FROM interaction_requests WHERE id = $1',
    [wsProposal.body.interactionId],
  )).mins);
  assert.ok(wsWindow > 40 && wsWindow <= 45, `提案 interact はワークスペース TTL を使う: ${wsWindow}分`);
  assert.equal((await call(routes.interactionDecision, wsProposal.body.interactionId, { expectedVersion: 1, decision: 'allow' })).status, 202);
  const wsApprovalMins = Number((await one(
    'SELECT EXTRACT(EPOCH FROM (expires_at - clock_timestamp())) / 60 AS mins FROM tool_approvals WHERE tool_call_id = $1',
    [wsProposal.body.toolCallId],
  )).mins);
  assert.ok(wsApprovalMins > 40 && wsApprovalMins <= 45, `tool_approvals 失効はワークスペース TTL: ${wsApprovalMins}分`);
  const wsDecisionAudit = await one("SELECT details FROM audit_events WHERE action = 'approval_decision_submitted' AND target_id = $1", [wsProposal.body.interactionId]);
  assert.equal(wsDecisionAudit.details.approvalTtlMinutes, 45, '判定監査は実効 (オーバーライド) TTL を記録する');
  await drain();

  // 破損行 fail-fast: 保存値が不正ならフォールバックせず提案経路 503（沈黙降格なし・worker 起動時と同じ方針）。
  await query("UPDATE admin_settings SET setting_value = 'corrupt' WHERE setting_key = 'approval.ttl_minutes'");
  assert.equal(
    (await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ...ticketArgs, comment: '破損行検証' } })).status,
    503,
    '破損 TTL 行は提案経路を fail-fast 503 で止める',
  );
  const ttlDelete = await adminTtlRoute.DELETE(new Request('http://localhost/api/v1/admin/settings/ttl', { method: 'DELETE' }));
  assert.equal(ttlDelete.status, 200);
  assert.deepEqual((await ttlDelete.json()).removedKeys, ['approval.ttl_minutes']);
  // DELETE は保存値の生文字列をそのまま記録する契約（破損行でも追跡可能・route.ts 参照）。
  // 直前の破損行検証で保存値は 'corrupt' のため、監査値も 'corrupt' になることを確認する。
  assert.equal((await one("SELECT details FROM audit_events WHERE action = 'admin_ttl_settings_reset' AND target_id = 'ttl'")).details.previousApprovalTtlMinutes, 'corrupt', 'リセットは保存値の生文字列（破損行を含む）を監査する');
  const ttlAfterReset = (await (await adminTtlRoute.GET(new Request('http://localhost/api/v1/admin/settings/ttl'))).json()).settings;
  assert.equal(ttlAfterReset.source, 'default', 'リセット後は source=default に戻る');

  const consumedApproval = await one('SELECT id FROM tool_approvals WHERE tool_call_id = $1', [proposal.body.toolCallId]);
  const consumedRevoke = await call(routes.revoke, consumedApproval.id, { reason: '実行済みは取り消せない' });
  assert.equal(consumedRevoke.status, 409, 'consumed approvals cannot be revoked');
  assert.equal(consumedRevoke.body.error, 'Approval was already consumed or the tool call is no longer pending', 'consumed 拒否の理由文字列');

  const revocable = await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-102', status: 'done', comment: '取り消し確認' } });
  assert.equal(revocable.status, 201);
  assert.equal((await call(routes.interactionDecision, revocable.body.interactionId, { expectedVersion: 1, decision: 'allow' })).status, 202);
  const liveApprovalId = (await one('SELECT id FROM tool_approvals WHERE tool_call_id = $1', [revocable.body.toolCallId])).id;
  const dashBefore = await (await routes.dashboard(new Request('http://localhost/api/v1/dashboard'))).json();
  assert.ok(dashBefore.approvals.some((item: { id: string }) => item.id === liveApprovalId), '実行前の承認はダッシュボードに取り消し可能として並ぶ');

  const revokeEventsBefore = (await one("SELECT COUNT(*)::int AS n FROM session_events WHERE session_id = $1 AND event_type = 'approval_revoked'", [sessionId])).n;
  const revokeKey = randomUUID();
  const revoked = await call(routes.revoke, liveApprovalId, { reason: '方針変更により実行を止める' }, revokeKey);
  assert.equal(revoked.status, 200, JSON.stringify(revoked.body));
  assert.equal(revoked.body.state, 'revoked');
  assert.equal((await one("SELECT COUNT(*)::int AS n FROM session_events WHERE session_id = $1 AND event_type = 'approval_revoked'", [sessionId])).n, revokeEventsBefore + 1, '取り消しは session_events にも 1 件残る');
  await drain();
  const revokedCall = await one('SELECT state, result FROM tool_calls WHERE id = $1', [revocable.body.toolCallId]);
  assert.equal(revokedCall.state, 'rejected');
  assert.equal(revokedCall.result.reason, 'approval_revoked');
  assert.equal((await one("SELECT status FROM mock_tickets WHERE ticket_id = 'DEMO-102'")).status, 'open', '取り消した承認はチケットへ副作用を残さない');
  assert.equal((await one('SELECT state FROM interaction_requests WHERE id = $1', [revocable.body.interactionId])).state, 'revoked');
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM commands WHERE interaction_id = $1 AND state = 'failed'", [revocable.body.interactionId])).count, 1, 'キューに残った allow コマンドは failed で終了する');
  assert.equal((await one('SELECT COUNT(*)::int AS count FROM outbox WHERE status = \'pending\'')).count, 0, '取り消し後に自動再送されない');
  assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'running', '取り消し後もセッションは待機せず再開する');
  const revokeAudit = await one("SELECT details FROM audit_events WHERE action = 'approval_revoked' AND target_id = $1", [liveApprovalId]);
  assert.equal(revokeAudit.details.reason, '方針変更により実行を止める');
  assert.equal(revokeAudit.details.toolCallId, revocable.body.toolCallId);
  assert.equal(revokeAudit.details.idempotencyKey, revokeKey, '監査に使用した Idempotency-Key を復元できる');
  const dashAfter = await (await routes.dashboard(new Request('http://localhost/api/v1/dashboard'))).json();
  assert.ok(!dashAfter.approvals.some((item: { id: string }) => item.id === liveApprovalId), '取り消した承認は再消去される');

  const replayRevoke = await call(routes.revoke, liveApprovalId, { reason: '方針変更により実行を止める' }, revokeKey);
  assert.equal(replayRevoke.status, 200, '同じ Idempotency-Key の再送は Replay として成功');
  assert.equal(replayRevoke.body.replayed, true);
  const otherKeyRevoke = await call(routes.revoke, liveApprovalId, { reason: '別のキーで再取り消し' });
  assert.equal(otherKeyRevoke.status, 409, '別キーの再取り消しは拒否');
  assert.equal(otherKeyRevoke.body.error, 'Approval already revoked', '既に取り消し済み拒否の理由文字列');
  assert.equal((await call(routes.revoke, liveApprovalId, {})).status, 422, '取り消しには理由が必須');
  const noKeyResponse = await routes.revoke(new Request('http://localhost/api/v1/approvals/x/revocations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'キー無し' }),
  }), { params: Promise.resolve({ id: liveApprovalId }) });
  assert.equal(noKeyResponse.status, 422, 'Idempotency-Key 無しは拒否');
  assert.equal((await call(routes.revoke, 'approval-not-found', { reason: '存在しない' })).status, 404, '存在しない承認は 404');

  const denied = await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-101', status: 'in_progress', comment: 'deny 検証' } });
  assert.equal(denied.status, 201);
  await call(routes.interactionDecision, denied.body.interactionId, { expectedVersion: 1, decision: 'deny', reason: '不要' });
  await drain();
  const deniedApproval = await one('SELECT id FROM tool_approvals WHERE tool_call_id = $1', [denied.body.toolCallId]);
  assert.equal((await call(routes.revoke, deniedApproval.id, { reason: 'deny は取り消せない' })).status, 409, 'deny の承認は取り消せない');

  // 承認者以外の取り消し試行は 403（セッション Cookie はモックフォールバックより優先される）。
  process.env.AGENTSTACK_SESSION_SECRET = 'workflow-check-session-secret-0123456789ab';
  const { signSession, SESSION_COOKIE_NAME } = await import('../src/server/auth');
  const operatorToken = signSession({ id: 'operator-1', role: 'operator' });
  const operatorResponse = await routes.revoke(new Request('http://localhost/api/v1/approvals/x/revocations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), Cookie: `${SESSION_COOKIE_NAME}=${operatorToken}` },
    body: JSON.stringify({ reason: 'operator では取り消せない' }),
  }), { params: Promise.resolve({ id: consumedApproval.id }) });
  assert.equal(operatorResponse.status, 403, '非承認者の取り消しは拒否');

  // 仕様確認（#61 / 第22弾レビュー）: 期限切れ（未消費）の承認は expires_at を理由に 409 せず、
  // 取り消し（revoked）として台帳化できる。将来 expires_at→409 の防御的追加が無音で仕様を変えないよう pins する。
  const expiredRevocable = await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-102', status: 'done', comment: '期限切れ取り消し' } });
  assert.equal(expiredRevocable.status, 201);
  assert.equal((await call(routes.interactionDecision, expiredRevocable.body.interactionId, { expectedVersion: 1, decision: 'allow' })).status, 202);
  const expiredApprovalId = (await one('SELECT id FROM tool_approvals WHERE tool_call_id = $1', [expiredRevocable.body.toolCallId])).id;
  // 承認者は MOCK_AUTH_ENABLED=true のフォールバック解決に依存（mock auth を切った環境では Cookie 無しで 401。
  // 有効 Cookie だが非承認者→403 のケースは上の operator 検証で別途担保済み）。
  await query("UPDATE tool_approvals SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1", [expiredApprovalId]);
  const expiredRevokeEventsBefore = (await one("SELECT COUNT(*)::int AS n FROM session_events WHERE session_id = $1 AND event_type = 'approval_revoked'", [sessionId])).n;
  const expiredRevoke = await call(routes.revoke, expiredApprovalId, { reason: '期限切れの実行前承認を取り消す' }, randomUUID());
  assert.equal(expiredRevoke.status, 200, '期限切れ承認は 409 されず revoked 台帳化できる');
  assert.equal(expiredRevoke.body.state, 'revoked');
  assert.notEqual((await one('SELECT revoked_at FROM tool_approvals WHERE id = $1', [expiredApprovalId])).revoked_at, null, 'revoked 台帳（revoked_at）が残る');
  assert.equal((await one("SELECT COUNT(*)::int AS n FROM session_events WHERE session_id = $1 AND event_type = 'approval_revoked'", [sessionId])).n, expiredRevokeEventsBefore + 1, '期限切れ取り消しも session_events に 1 件残る');
  await drain(); // キュー内の allow を revoked として決済しておく（FI-L09 節の状態と交差させない）
  // drain 後の決済結果をこのブロック自体で検証する（失敗を FI-L09 の同名アサートに帰属させない）。
  // 決済主体は revoke ルート（同期）で、worker は revoked interaction をスキップするだけ——
  // ここは「revoke ルートが確定した値を drain が上書きしないこと」の pin であり、worker 側再判定へ変えるなら意図的に壊すこと。
  const expiredRevokedCall = await one('SELECT state, result FROM tool_calls WHERE id = $1', [expiredRevocable.body.toolCallId]);
  assert.equal(expiredRevokedCall.state, 'rejected', '期限切れ取り消し後の tool_call は rejected で決済される');
  assert.equal(expiredRevokedCall.result.reason, 'approval_revoked');
  assert.equal((await one('SELECT consumed_at FROM tool_approvals WHERE id = $1', [expiredApprovalId])).consumed_at, null, '期限切れ取り消し経路は drain 後も消費しない');
  assert.equal((await one("SELECT COUNT(*)::int AS n FROM commands WHERE interaction_id = $1 AND state = 'failed'", [expiredRevocable.body.interactionId])).n, 1, 'キューの allow は failed で決済');

  // FI-L09（Issue #36 / §12）: 承認有効期限切れの消費試行は失敗で確定する。
  // Tool を実行せず、consumed を残さず、自動再提案・自動再送もしない（sleep 不使用：expires_at を書く）。
  const expired = await call(routes.toolCalls, sessionId, { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-102', status: 'done', comment: '期限切れ承認' } });
  assert.equal(expired.status, 201);
  await call(routes.interactionDecision, expired.body.interactionId, { expectedVersion: 1, decision: 'allow' });
  await query("UPDATE tool_approvals SET expires_at = NOW() - INTERVAL '1 minute' WHERE tool_call_id = $1", [expired.body.toolCallId]);
  const toolCallsBefore = (await one('SELECT COUNT(*)::int AS n FROM tool_calls')).n;
  await drain();
  const expiredCall = await one('SELECT state, result FROM tool_calls WHERE id = $1', [expired.body.toolCallId]);
  assert.equal(expiredCall.state, 'failed', '期限切れ承認は消費してはならない');
  assert.equal(expiredCall.result.reason, 'approval_not_valid_for_action');
  assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'blocked', '期限切れ承認でセッションは blocked 停止する');
  assert.equal((await one('SELECT consumed_at FROM tool_approvals WHERE tool_call_id = $1', [expired.body.toolCallId])).consumed_at, null, '期限切れ承認に消費記録を残さない');
  assert.equal((await one("SELECT status FROM mock_tickets WHERE ticket_id = 'DEMO-102'")).status, 'open', '期限切れ承認にチケット副作用が無い');
  assert.equal((await one('SELECT COUNT(*)::int AS n FROM mock_ticket_applications WHERE tool_call_id = $1', [expired.body.toolCallId])).n, 0, '期限切れ承認で適用台帳を書かない');
  assert.equal((await one("SELECT COUNT(*)::int AS n FROM commands WHERE interaction_id = $1 AND state = 'failed'", [expired.body.interactionId])).n, 1, '期限切れコマンドは failed で終了');
  assert.equal((await one("SELECT COUNT(*)::int AS n FROM outbox WHERE status = 'pending'")).n, 0, '期限切れ後の自動再送をしない');
  assert.equal((await one('SELECT COUNT(*)::int AS n FROM tool_calls')).n, toolCallsBefore, '期限切れ後に自動再提案しない');
  await query("UPDATE sessions SET state = 'running' WHERE id = $1 AND state = 'blocked'", [sessionId]);

  assert.equal((await call(routes.complete, sessionId, {})).status, 202);
  await drain();
  assert.equal((await one('SELECT status FROM tasks WHERE id = $1', [implementationId])).status, 'review_pending', 'session completion does not complete the task');
  assert.equal((await call(routes.review, implementationId, { result: 'fail', evidence: '受入条件REQ-2の証跡が不足' })).body.status, 'changes_requested');
  assert.equal((await call(routes.review, implementationId, { result: 'pass', evidence: '再確認' })).status, 409);

  const restarted = await call(routes.start, implementationId, {});
  assert.equal(restarted.status, 202);
  await drain();
  const retrySessionId = restarted.body.sessionId as string;
  assert.equal((await one('SELECT agent_definition_version_id FROM sessions WHERE id = $1', [retrySessionId])).agent_definition_version_id, definition.body.id);
  await query("INSERT INTO mock_tickets (ticket_id, status) VALUES ('DEMO-103', 'open')");
  const vanished = await call(routes.toolCalls, retrySessionId, { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-103', status: 'done' } });
  assert.equal(vanished.status, 201);
  await query("DELETE FROM mock_tickets WHERE ticket_id = 'DEMO-103'");
  await call(routes.interactionDecision, vanished.body.interactionId, { expectedVersion: 1, decision: 'allow' });
  await drain();
  assert.equal((await one('SELECT state FROM tool_calls WHERE id = $1', [vanished.body.toolCallId])).state, 'failed', 'updates that affect no ticket are not reported as succeeded');
  assert.equal((await call(routes.complete, retrySessionId, {})).status, 202);
  await drain();
  assert.equal((await call(routes.review, implementationId, { result: 'pass', evidence: '再提出で受入条件を確認' })).body.status, 'completed');

  const verifying = await call(routes.start, verificationId, {});
  assert.equal(verifying.status, 202, 'verification tasks run on a free mock slot when no mock reviewer slot exists');
  // P09 正式方針 B（Issue #4・ユーザー決定 2026-11-27）: reviewer のモック枠が無い場合、最小番号の空きモック枠にフォールバックする。
  // ここでは PDM 枠（2）と実装枠（4）が空いているため 2 に着地し、役割不一致が監査に記録される。
  assert.equal(verifying.body.slotNumber, 2, 'the P09 fallback uses the lowest-numbered free mock slot');
  const fallbackAudit = await one(
    "SELECT details FROM audit_events WHERE action = 'mock_task_start_requested' AND target_id = $1 ORDER BY id DESC LIMIT 1",
    [verificationId],
  );
  assert.deepEqual(
    [fallbackAudit.details.roleRequested, fallbackAudit.details.slotRole, fallbackAudit.details.slotMode, fallbackAudit.details.roleMatched],
    ['reviewer', 'pdm', 'mock', false],
    'the audit event records the P09 role mismatch',
  );
  await drain();
  const verificationSessionId = verifying.body.sessionId as string;
  assert.equal((await one('SELECT agent_definition_version_id FROM sessions WHERE id = $1', [verificationSessionId])).agent_definition_version_id, 'agentdef-reviewer-v1');

  const businessArtifact = await one('SELECT artifact_id FROM artifact_versions WHERE id = $1', [businessRequirementVersionId]);
  assert.equal((await call(routes.versions, businessArtifact.artifact_id, { expectedLatestVersion: 1, content: { summary: 'あ'.repeat(3994) } })).status, 422, 'revision summaries reserve room for the derived REQ-1 prefix');
  const revised = await call(routes.versions, businessArtifact.artifact_id, { expectedLatestVersion: 1, content: { summary: 'BR-1: 改訂版', items: ['BR-1: 改訂'] } });
  assert.equal(revised.status, 201);
  assert.ok(revised.body.blockedTaskIds.includes(verificationId) && !revised.body.blockedTaskIds.includes(implementationId));
  assert.equal((await call(routes.complete, verificationSessionId, {})).status, 202);
  await drain();
  assert.equal((await one('SELECT status FROM tasks WHERE id = $1', [verificationId])).status, 'blocked', 'completion keeps upstream-change blocks');
  assert.equal((await call(routes.review, verificationId, { result: 'pass', evidence: 'stale' })).status, 409, 'blocked work cannot be reviewed');
  assert.equal((await one('SELECT status FROM artifact_versions WHERE id = $1', [businessRequirementVersionId])).status, 'superseded');
  assert.equal((await one('SELECT status FROM artifact_versions WHERE id = $1', [requirementVersionId])).status, 'upstream_changed');
  assert.deepEqual((await one('SELECT parent_version_ids FROM artifact_versions WHERE id = $1', [revised.body.versionId])).parent_version_ids, [planVersionId]);
  assert.equal((await call(routes.start, verificationId, {})).status, 409, 'blocked tasks cannot start from an old requirement');
  assert.equal((await call(routes.decide, requirementVersionId, { decision: 'approve' })).status, 409, 'old versions cannot be approved');
  assert.equal((await call(routes.versions, businessArtifact.artifact_id, { expectedLatestVersion: 1, content: { summary: 'stale' } })).status, 409, 'stale version writes are rejected');

  // 負例: 役割に有効なエージェント定義が無い場合は 409 で拒否し、定義 NULL のセッションを作らない。
  const pdmActive = await one("SELECT id FROM agent_definition_versions WHERE role = 'pdm' AND status = 'active'");
  await query("UPDATE agent_definition_versions SET status = 'retired' WHERE id = $1", [pdmActive.id]);
  const probeTaskId = randomUUID();
  await query(
    `INSERT INTO tasks (id, title, status, priority, requirement_version_id, acceptance_criteria, assignee_role)
     VALUES ($1, 'PDM タスク（負例）', 'queued', '中', NULL, '', 'pdm')`,
    [probeTaskId],
  );
  const missingDefinition = await call(routes.start, probeTaskId, {});
  assert.equal(missingDefinition.status, 409, 'a role without an active definition is refused instead of starting with NULL');
  assert.match(missingDefinition.body.error, /No active agent definition/);
  await query("UPDATE agent_definition_versions SET status = 'active' WHERE id = $1", [pdmActive.id]);
  assert.equal((await call(routes.start, probeTaskId, {})).status, 202, 'restoring the active definition makes the same start succeed');
  const probeSessionId = (await one('SELECT id FROM sessions WHERE task_id = $1', [probeTaskId])).id;
  await query('DELETE FROM outbox WHERE command_id IN (SELECT id FROM commands WHERE session_id = $1)', [probeSessionId]);
  await query('DELETE FROM commands WHERE session_id = $1', [probeSessionId]);
  await query("DELETE FROM slot_reservations WHERE session_id = $1", [probeSessionId]);
  await query("DELETE FROM sessions WHERE id = $1", [probeSessionId]);
  await query('DELETE FROM tasks WHERE id = $1', [probeTaskId]);

  // 負例: 空きモック枠が無い場合のキュー保持理由は no_free_slot に分離される。
  await query(
    `INSERT INTO tasks (id, title, status, priority, requirement_version_id, acceptance_criteria, assignee_role)
     VALUES ($1, '全枠占用（負例）', 'queued', '中', NULL, '', 'engineer')`,
    [probeTaskId],
  );
  // 枠1〜4に残る未解放予約を先に解放してからフェイクのセッションと予約を入れる
  await query('UPDATE slot_reservations SET released_at = NOW() WHERE slot_number IN (1, 2, 3, 4) AND released_at IS NULL');
  for (const slot of [1, 2, 3, 4]) {
    await query("INSERT INTO sessions (id, slot_number, state) VALUES ($1, $2, 'running')", [`no-free-slot-${slot}`, slot]);
    await query('INSERT INTO slot_reservations (slot_number, session_id) VALUES ($1, $2)', [slot, `no-free-slot-${slot}`]);
  }
  const noFree = await call(routes.start, probeTaskId, {});
  assert.equal(noFree.status, 202);
  assert.equal(noFree.body.state, 'queued', 'the task stays queued when the pool is full');
  assert.equal(noFree.body.reason, 'no_free_slot', 'a full pool is reported separately from a busy role slot');
  const noFreeAudit = await one(
    "SELECT details FROM audit_events WHERE action = 'task_kept_queued' AND target_id = $1 ORDER BY id DESC LIMIT 1",
    [probeTaskId],
  );
  assert.equal(noFreeAudit.details.reason, 'no_free_slot', 'the separated reason is written to the audit event');
  await query("DELETE FROM slot_reservations WHERE session_id LIKE 'no-free-slot-%'");
  await query("DELETE FROM sessions WHERE id LIKE 'no-free-slot-%'");
  await query('DELETE FROM tasks WHERE id = $1', [probeTaskId]);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
