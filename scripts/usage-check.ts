import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

async function main() {
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required');
  const databaseName = `agentstack_usage_${process.pid}`;
  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = '/postgres';
  const testUrl = new URL(sourceUrl);
  testUrl.pathname = `/${databaseName}`;
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  await admin.end();
  process.env.DATABASE_URL = testUrl.toString();

  const { pool, ensureDatabase, query } = await import('../src/server/db');
  try {
    await ensureDatabase();
    await run(query);
    console.log('Usage checks passed: tool call / intervention / active_seconds ledger, intervention wait evidence, P13 approved matrix enforcement (on_prem×code 480分, cloud×non_code 30分, LEAST override with definition limit, definition-limit fallback when matrix row is missing) with auto-progression stop, decision bypass, 15-minute extension window, deny keeps session blocked, AT33 outcomes with unmeasured token/cost kept null.');
  } finally {
    await pool.end();
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await cleanup.end();
  }
}

async function run(query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[] }>) {
  const { enforceUsageLimits, processOne } = await import('../worker/process');
  const routes = {
    complete: (await import('../src/app/api/v1/sessions/[id]/complete/route')).POST,
    toolCalls: (await import('../src/app/api/v1/sessions/[id]/tool-calls/route')).POST,
    answer: (await import('../src/app/api/v1/interactions/[id]/answers/route')).POST,
    decide: (await import('../src/app/api/v1/interactions/[id]/decisions/route')).POST,
    usageGet: (await import('../src/app/api/v1/usage/route')).GET,
    dashboardGet: (await import('../src/app/api/v1/dashboard/route')).GET,
  };
  const one = async (text: string, values?: unknown[]) => (await query(text, values)).rows[0];
  const drain = async () => { while (await processOne()) { /* run until idle */ } };

  async function post(handler: (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>,
    id: string, body: object, key = randomUUID()) {
    const request = new Request('http://localhost/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    const response = await handler(request, { params: Promise.resolve({ id }) });
    return { status: response.status, body: await response.json() };
  }

  // 1) 人の回答 1 件が intervention として台帳化され、待機時間と resolved_at が記録される。
  const question = await one("SELECT id, version FROM interaction_requests WHERE id = 'request-question'");
  assert.equal((await post(routes.answer, question.id, { expectedVersion: Number(question.version), answer: '更新日時が新しい順' })).status, 202);
  await drain();
  const intervention = await one(
    "SELECT quantity, evidence FROM usage_records WHERE session_id = 'session-engineer' AND metric = 'intervention'",
  );
  assert.equal(Number(intervention.quantity), 1);
  assert.ok(Number(intervention.evidence.waitSeconds) >= 0, 'wait seconds recorded on intervention evidence');
  assert.ok((await one("SELECT resolved_at FROM interaction_requests WHERE id = 'request-question'")).resolved_at, 'resolved_at recorded');

  // 2) 承認済み Tool 提案が tool_call_proposed として台帳化される。
  const proposal = await post(routes.toolCalls, 'session-engineer', { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-101', status: 'in_progress' } });
  assert.equal(proposal.status, 201);
  assert.equal((await post(routes.decide, proposal.body.interactionId, { expectedVersion: 1, decision: 'allow' })).status, 202);
  await drain();
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM usage_records WHERE session_id = 'session-engineer' AND metric = 'tool_call_proposed'")).count, 1);

  // 3) P13 承認マトリクス超で警告 interaction が作られ、自動進行が止まる。
  //    engineer は on_prem×code_development、定義 max_active_minutes=0 なのでマトリクスの 480 分が実効上限。
  //    （定義値 0 は無制限ではなくマトリクス適用。9 時間経過で超過。）
  await query("UPDATE sessions SET started_at = NOW() - INTERVAL '9 hours' WHERE id = 'session-engineer'");
  assert.equal(await enforceUsageLimits(), 1, 'one over-limit session is warned at the approved matrix limit');
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-engineer'")).state, 'waiting_approval');
  const limitRequest = await one("SELECT id, prompt FROM interaction_requests WHERE session_id = 'session-engineer' AND id LIKE 'request-usage-limit-%' AND state = 'open'");
  assert.ok(limitRequest);
  assert.match(limitRequest.prompt, /上限 480 分（環境 on_prem×作業種別 code_development）/, 'warning text shows the approved matrix limit');
  const engineerAudit = await one("SELECT details FROM audit_events WHERE action = 'usage_limit_exceeded' AND target_id = 'session-engineer'");
  assert.equal(engineerAudit.details.runtimeEnvironment, 'on_prem', 'audit records runtime environment');
  assert.equal(engineerAudit.details.workType, 'code_development', 'audit records work type');
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM audit_events WHERE action = 'usage_limit_exceeded' AND target_id = 'session-engineer'")).count, 1);

  // 判断系以外の command は上限超過中は claim されず保留のまま（自動進行の停止）。
  await query(
    `INSERT INTO commands (id, session_id, command_type, payload, payload_hash, idempotency_key, actor_id, state)
     VALUES ('cmd-usage-check', 'session-engineer', 'start_task', '{"source":"usage_check"}'::jsonb, 'usage-check', 'usage-check', 'usage-check', 'pending')`,
  );
  await query("INSERT INTO outbox (command_id) VALUES ('cmd-usage-check')");
  assert.equal(await processOne(), false, 'non-decision command is not claimed while over the limit');
  assert.equal((await one("SELECT status FROM outbox WHERE command_id = 'cmd-usage-check'")).status, 'pending');
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-engineer'")).state, 'waiting_approval');

  // 4) 「延長」判断は判断系なので上限超過でも claim され、猶予窓を通じて自動進行が再開する。
  assert.equal((await post(routes.decide, limitRequest.id, { expectedVersion: 1, decision: 'allow' })).status, 202);
  await drain();
  assert.ok((await one("SELECT limit_extension_until FROM sessions WHERE id = 'session-engineer'")).limit_extension_until, 'extension window granted');
  assert.equal((await one("SELECT c.state FROM outbox o JOIN commands c ON c.id = o.command_id WHERE o.command_id = 'cmd-usage-check'")).state, 'delivered_observed', 'queued command processed inside the extension window');

  // 延長後の完了は通常どおり証拠付きで完了し、稼働時間が台帳化する。
  assert.equal((await post(routes.complete, 'session-engineer', {})).status, 202);
  await drain();
  const done = await one("SELECT state, termination_evidence, released_at FROM sessions WHERE id = 'session-engineer'");
  assert.deepEqual([done.state, done.termination_evidence], ['completed', 'mock_adapter_completed'], 'complete command processed within the extension window');
  assert.ok((await one("SELECT quantity FROM usage_records WHERE session_id = 'session-engineer' AND metric = 'active_seconds'")).quantity > 7200, 'backdated runtime is metered on completion');

  // 5) クラウド×非コード開発マトリクスと LEAST 上書き: pm 枠（slot 3）を cloud にし、
  //    pm は work_type=non_code_development なので承認マトリクス 30 分が実効上限になる。
  await query("UPDATE agent_slots SET runtime_environment = 'cloud' WHERE slot_number = 3");
  await query("UPDATE sessions SET started_at = NOW() - INTERVAL '20 minutes' WHERE id = 'session-pm'");
  assert.equal(await enforceUsageLimits(), 0, 'cloud×non_code 30分マトリクス上限に対して 20 分経過は未超過');
  // 定義レベルのより厳しい上限（5 分）はマトリクス（30 分）と両方適用（LEAST）で発火する。
  await query("UPDATE agent_definition_versions SET max_active_minutes = 5 WHERE role = 'pm'");
  assert.equal(await enforceUsageLimits(), 1, '定義値 5 分がマトリクス 30 分より厳しいため LEAST で発火');
  const pmRequest = await one("SELECT id, prompt FROM interaction_requests WHERE session_id = 'session-pm' AND id LIKE 'request-usage-limit-%' AND state = 'open'");
  assert.match(pmRequest.prompt, /上限 5 分（環境 cloud×作業種別 non_code_development）/, 'warning text shows effective LEAST limit');
  assert.equal((await post(routes.decide, pmRequest.id, { expectedVersion: 1, decision: 'deny' })).status, 202);
  await drain();
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-pm'")).state, 'blocked', 'deny keeps the session stopped');
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM sessions WHERE id = 'session-pm' AND limit_extension_until IS NOT NULL")).count, 0, 'deny grants no extension');

  // 5b) ポリシー行欠落の fail-safe: マトリクス行が欠けても定義の明示上限（>0）が実効上限になり、
  //     黙って無制限にならないこと（CTO レビュー指摘対応）。pm 定義は step5 で 5 分、slot 3 は cloud。
  await query("DELETE FROM usage_limit_policies WHERE runtime_environment = 'cloud' AND work_type = 'non_code_development'");
  await query("UPDATE sessions SET state = 'running', started_at = NOW() - INTERVAL '30 minutes', limit_extension_until = NULL WHERE id = 'session-pm'");
  assert.equal(await enforceUsageLimits(), 1, 'マトリクス行欠落時も定義上限 5 分で警告（fail-safe）');
  const noPolicyRequest = await one("SELECT prompt FROM interaction_requests WHERE session_id = 'session-pm' AND id LIKE 'request-usage-limit-%' AND state = 'open' ORDER BY created_at DESC");
  assert.match(noPolicyRequest.prompt, /上限 5 分/, 'missing matrix row falls back to the explicit definition limit');
  await query("INSERT INTO usage_limit_policies (runtime_environment, work_type, max_active_minutes) VALUES ('cloud', 'non_code_development', 30) ON CONFLICT (runtime_environment, work_type) DO NOTHING");

  // 6) AT33 指標: 測れるものは数値、測れないものは null（0 にしない）。
  const usage = await (await routes.usageGet(new Request('http://127.0.0.1:3100/api/v1/usage'))).json();
  assert.equal(usage.summary.toolCalls.proposed, 1);
  assert.equal(usage.summary.toolCalls.succeeded, 1);
  assert.equal(usage.summary.interventions.count, 4, 'answer, tool approval, limit allow and limit deny are all interventions');
  assert.equal(usage.summary.tokens.status, 'unmeasured');
  assert.equal(usage.summary.tokens.value, null, 'tokens must not be faked as 0');
  assert.equal(usage.outcomes.costPerAcceptedOutcome.status, 'unmeasured');
  assert.equal(usage.outcomes.costPerAcceptedOutcome.value, null, 'cost per outcome must not be faked as 0');
  assert.equal(usage.outcomes.uc01CompletionRate.status, 'measured');
  assert.ok(usage.outcomes.uc01CompletionRate.value >= 16 && usage.outcomes.uc01CompletionRate.value <= 100);
  assert.equal(usage.outcomes.traceabilityCompleteness.status, 'measured');
  assert.equal(usage.outcomes.traceabilityCompleteness.value, 100, 'the single tool call has approval evidence');
  assert.ok(usage.outcomes.timeToInterventionAvgSeconds.status === 'measured' && usage.outcomes.timeToInterventionAvgSeconds.value >= 0,
    'intervention wait time is measurable once decisions resolve');
  assert.equal(usage.limits.warnedSessions, 2);

  const dashboard = await (await routes.dashboardGet(new Request('http://127.0.0.1:3100/api/v1/dashboard'))).json();
  assert.ok(dashboard.usage, 'dashboard payload carries usage');
  assert.equal(dashboard.usage.toolCallsTotal, 1);
  assert.equal(dashboard.usage.interventions, 4);
  assert.ok(Number(dashboard.usage.avgWaitSeconds) >= 0);
  assert.ok(Number(dashboard.usage.activeSeconds) > 7200, 'active_seconds recorded at completion');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
