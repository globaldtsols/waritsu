import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;

async function main() {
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
    console.log('Workflow checks passed: artifact approvals, upstream blocking, task dependencies/cycles, review separation, pinned definitions, approved tool digest, outcome_unknown reconciliation, tool limits, queued reasons, missing-definition guard, and P09 fallback audit.');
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
