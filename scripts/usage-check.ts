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
    console.log('Usage checks passed: tool call / intervention / active_seconds ledger, intervention wait evidence, P13 approved matrix enforcement（承認セル検証: on_prem×non_code 240分, cloud×code 60分, cloud×non_code 30分, on_prem×code 480分）, LEAST both directions (definition caps matrix and matrix caps definition), fail-safe fallbacks (matrix row missing keeps definition limit; unlimited only when both sides undefined), re-warning after grace window expiry, auto-progression stop, decision bypass, 15-minute extension window, deny keeps session blocked, AT33 outcomes with unmeasured token/cost kept null and overLimitActiveSessions consistency, Issue #69 cloud monthly budget (HR14-05 no-records no-enforcement, UTC calendar-month window, 100,000 JPY default, limit-raise boundary clears warning, allow returns running and re-warns, deny keeps session blocked, blocked session claim-side exclusion).');
  } finally {
    await pool.end();
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await cleanup.end();
  }
}

async function run(query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[] }>) {
  const { enforceBudgetLimits, enforceUsageLimits, processOne } = await import('../worker/process');
  const routes = {
    complete: (await import('../src/app/api/v1/sessions/[id]/complete/route')).POST,
    toolCalls: (await import('../src/app/api/v1/sessions/[id]/tool-calls/route')).POST,
    answer: (await import('../src/app/api/v1/interactions/[id]/answers/route')).POST,
    decide: (await import('../src/app/api/v1/interactions/[id]/decisions/route')).POST,
    usageGet: (await import('../src/app/api/v1/usage/route')).GET,
    dashboardGet: (await import('../src/app/api/v1/dashboard/route')).GET,
    budgetAdminGet: (await import('../src/app/api/v1/admin/settings/budget/route')).GET,
  };
  const one = async (text: string, values?: unknown[]) => (await query(text, values)).rows[0];
  const drain = async () => { while (await processOne()) { /* run until idle */ } };
  // 警告 interaction をテスト準備として直接 resolved にし、セッションを実行可能状態へ戻す。
  // 判断 API を通さないため intervention 台帳（AT33 の 4 件アサート）には影響しない。
  const resolveLimit = async (sessionId: string, state: string, extension: 'NULL' | "NOW() - INTERVAL '1 minute'") => {
    await query("UPDATE interaction_requests SET state = 'resolved', resolved_at = NOW() WHERE session_id = $1 AND id LIKE 'request-usage-limit-%' AND state = 'open'", [sessionId]);
    await query(`UPDATE sessions SET state = $1, limit_extension_until = ${extension} WHERE id = $2`, [state, sessionId]);
  };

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

  // 3b) マトリクス承認値オンプレ×非コード開発 240 分: executive は定義 max_active_minutes=0。
  //     5 時間経過で超過 → 実効上限 240 分で警告することを確認（QA レビュー対応）。
  //     seed 状態が waiting_approval（判断待ち）なので、まず実行可能状態にしてから検証する
  //     （waiting_approval は停止待機中のため警告候補から除外される仕様）。
  await query("UPDATE sessions SET state = 'running', started_at = NOW() - INTERVAL '5 hours' WHERE id = 'session-executive'");
  assert.equal(await enforceUsageLimits(), 1, '経過 5 時間で承認値 240 分（on_prem×non_code_development）超過に警告');
  const execRequest = await one("SELECT prompt FROM interaction_requests WHERE session_id = 'session-executive' AND id LIKE 'request-usage-limit-%' AND state = 'open' ORDER BY created_at DESC");
  assert.match(execRequest.prompt, /上限 240 分（環境 on_prem×作業種別 non_code_development）/, 'warning text asserts the approved on_prem×non_code 240-minute cell');
  // API 集計の自然状態での突合: この時点の警告保留中・上限超過セッションは engineer と
  // executive の 2 件（合成状態でない）。enforce 候補条件と API 集計 CASE のズレを検出する。
  const earlyUsage = await (await routes.usageGet(new Request('http://127.0.0.1:3100/api/v1/usage'))).json();
  assert.equal(earlyUsage.limits.warnedSessions, 2, '警告済みは engineer と executive の 2 件（自然状態）');
  assert.equal(earlyUsage.limits.overLimitActiveSessions, 2, '警告保留中の上限超過セッション 2 件が API 集計と一致（自然状態）');
  await resolveLimit('session-executive', 'waiting_approval', 'NULL');
  await query("UPDATE sessions SET started_at = NOW() WHERE id = 'session-executive'");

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
  const ext = await one("SELECT limit_extension_until >= NOW() + INTERVAL '14 minutes' AS lower_bound_ok, limit_extension_until <= NOW() + INTERVAL '16 minutes' AS upper_bound_ok FROM sessions WHERE id = 'session-engineer'");
  assert.ok(ext.lower_bound_ok && ext.upper_bound_ok, 'extension window grants the approved 15-minute grace');
  assert.equal(await enforceUsageLimits(), 0, 'engineer inside the fresh grace window is not re-warned');
  assert.equal((await one("SELECT c.state FROM outbox o JOIN commands c ON c.id = o.command_id WHERE o.command_id = 'cmd-usage-check'")).state, 'delivered_observed', 'queued command processed inside the extension window');

  // 延長後の完了は通常どおり証拠付きで完了し、稼働時間が台帳化する。
  assert.equal((await post(routes.complete, 'session-engineer', {})).status, 202);
  await drain();
  const done = await one("SELECT state, termination_evidence, released_at FROM sessions WHERE id = 'session-engineer'");
  assert.deepEqual([done.state, done.termination_evidence], ['completed', 'mock_adapter_completed'], 'complete command processed within the extension window');
  assert.ok((await one("SELECT quantity FROM usage_records WHERE session_id = 'session-engineer' AND metric = 'active_seconds'")).quantity > 7200, 'backdated runtime is metered on completion');

  // 5) クラウド×非コード開発マトリクス（30 分）の正・逆方向の LEAST、マトリクス行欠落の
  //    fail-safe 双方、猶予窓満了後の再警告。pm 枠（slot 3）を cloud にする。
  //    pm は work_type=non_code_development、定義 max_active_minutes=0（seed）→ 実効上限 30 分。
  await query("UPDATE agent_slots SET runtime_environment = 'cloud' WHERE slot_number = 3");
  await query("UPDATE sessions SET started_at = NOW() - INTERVAL '20 minutes' WHERE id = 'session-pm'");
  assert.equal(await enforceUsageLimits(), 0, '経過 20 分は cloud×non_code_development の承認値 30 分に対して未超過');
  // 境界両方向 pin（QA R4）: ちょうど上限分で警告し、その直前は警告しない（超過判定の境界演算子を検証）。
  await query("UPDATE sessions SET started_at = NOW() - INTERVAL '29 minutes' WHERE id = 'session-pm'");
  assert.equal(await enforceUsageLimits(), 0, '経過 29 分は 30 分境界を割るので警告しない');
  await query("UPDATE sessions SET started_at = NOW() - INTERVAL '30 minutes' WHERE id = 'session-pm'");
  assert.equal(await enforceUsageLimits(), 1, '経過ちょうど 30 分で警告（ちょうど上限＝警告の境界を pin）');
  await resolveLimit('session-pm', 'running', 'NULL');
  await query("UPDATE sessions SET started_at = NOW() - INTERVAL '45 minutes' WHERE id = 'session-pm'");
  assert.equal(await enforceUsageLimits(), 1, '経過 45 分で承認値 30 分（cloud×non_code_development）超過に警告（マトリクス 30 の正方向検証）');
  const pm30 = await one("SELECT prompt FROM interaction_requests WHERE session_id = 'session-pm' AND id LIKE 'request-usage-limit-%' AND state = 'open' ORDER BY created_at DESC");
  assert.match(pm30.prompt, /上限 30 分（環境 cloud×作業種別 non_code_development）/, 'warning text asserts the approved cloud×non_code 30-minute cell');
  await resolveLimit('session-pm', 'running', 'NULL');

  // 5b) LEAST（定義側が厳しい方向）: 定義 5 分 < マトリクス 30 分 → 実効上限 5 分。
  await query("UPDATE agent_definition_versions SET max_active_minutes = 5 WHERE role = 'pm'");
  await query("UPDATE sessions SET started_at = NOW() - INTERVAL '10 minutes' WHERE id = 'session-pm'");
  assert.equal(await enforceUsageLimits(), 1, '定義 5 分がマトリクス 30 分より厳しいため LEAST で発火');
  const pmDefLimit = await one("SELECT id, prompt FROM interaction_requests WHERE session_id = 'session-pm' AND id LIKE 'request-usage-limit-%' AND state = 'open' ORDER BY created_at DESC");
  assert.match(pmDefLimit.prompt, /上限 5 分（環境 cloud×作業種別 non_code_development）/, 'warning text shows effective LEAST limit');
  assert.equal((await post(routes.decide, pmDefLimit.id, { expectedVersion: 1, decision: 'deny' })).status, 202);
  await drain();
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-pm'")).state, 'blocked', 'deny keeps the session stopped');
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM sessions WHERE id = 'session-pm' AND limit_extension_until IS NOT NULL")).count, 0, 'deny grants no extension');

  // 5c) LEAST（マトリクス側が厳しい方向）: 定義 120 分 > マトリクス 30 分 → 実効上限 30 分。
  //     マトリクス承認値がより緩い定義上限を刈ることを検証する。
  await query("UPDATE agent_definition_versions SET max_active_minutes = 120 WHERE role = 'pm'");
  await query("UPDATE sessions SET state = 'running', started_at = NOW() - INTERVAL '45 minutes', limit_extension_until = NULL WHERE id = 'session-pm'");
  assert.equal(await enforceUsageLimits(), 1, 'マトリクス 30 分が定義 120 分より厳しいため LEAST（逆方向）で発火');
  const pmMatrix = await one("SELECT prompt FROM interaction_requests WHERE session_id = 'session-pm' AND id LIKE 'request-usage-limit-%' AND state = 'open' ORDER BY created_at DESC");
  assert.match(pmMatrix.prompt, /上限 30 分（環境 cloud×作業種別 non_code_development）/, 'matrix cell caps the looser definition limit');

  // 5d) 猶予窓満了後の再警告: 満了済みの extension は次の超過警告を妨げない。
  await resolveLimit('session-pm', 'running', "NOW() - INTERVAL '1 minute'");
  assert.equal(await enforceUsageLimits(), 1, '満了した猶予窓では超過中に再警告される');

  // 5e) マトリクス行欠落の fail-safe（定義 >0 側）: 行欠落でも定義の明示上限（120 分）が
  //     実効上限になり、黙って無制限にならないこと（CTO レビュー指摘対応）。
  await query("DELETE FROM usage_limit_policies WHERE runtime_environment = 'cloud' AND work_type = 'non_code_development'");
  await resolveLimit('session-pm', 'running', 'NULL');
  await query("UPDATE sessions SET started_at = NOW() - INTERVAL '3 hours' WHERE id = 'session-pm'");
  assert.equal(await enforceUsageLimits(), 1, 'マトリクス行欠落時も定義上限 120 分で警告（fail-safe・定義側）');
  const noPolicy = await one("SELECT prompt FROM interaction_requests WHERE session_id = 'session-pm' AND id LIKE 'request-usage-limit-%' AND state = 'open' ORDER BY created_at DESC");
  assert.match(noPolicy.prompt, /上限 120 分（環境 cloud×作業種別 non_code_development）/, 'missing matrix row falls back to the explicit definition limit');

  // 5f) fail-safe の逆側（文書化された動作）: 定義 0 × マトリクス行欠落 = 双方未定義なので
  //     無制限になる。この組合せでだけ無制限になることを検証する。
  await resolveLimit('session-pm', 'running', 'NULL');
  await query("UPDATE agent_definition_versions SET max_active_minutes = 0 WHERE role = 'pm'");
  await query("UPDATE sessions SET started_at = NOW() - INTERVAL '7 days' WHERE id = 'session-pm'");
  assert.equal(await enforceUsageLimits(), 0, '定義 0×マトリクス行欠落は無制限（文書化された動作）なので警告しない');
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-pm'")).state, 'running', 'session keeps running when both limits are undefined');
  // worker の claim 条件の「双方未定義＝無制限なので claim 可」分岐を通す（無制限なのに
  // command が永遠に claim されず沈黙凍結するリグレッションを検出する）。
  await query(
    `INSERT INTO commands (id, session_id, command_type, payload, payload_hash, idempotency_key, actor_id, state)
     VALUES ('cmd-usage-check2', 'session-pm', 'start_task', '{"source":"usage_check"}'::jsonb, 'usage-check2', 'usage-check2', 'usage-check2', 'pending')`,
  );
  await query("INSERT INTO outbox (command_id) VALUES ('cmd-usage-check2')");
  await drain();
  assert.equal((await one("SELECT c.state FROM outbox o JOIN commands c ON c.id = o.command_id WHERE o.command_id = 'cmd-usage-check2'")).state, 'delivered_observed', '無制限（双方未定義）でも非判断系 command は claim され自動進行する');
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-pm'")).state, 'running', 'pm still running after the unlimited-claim drain');
  await query("INSERT INTO usage_limit_policies (runtime_environment, work_type, max_active_minutes) VALUES ('cloud', 'non_code_development', 30) ON CONFLICT (runtime_environment, work_type) DO NOTHING");

  // 5g) マトリクス承認値クラウド×コード開発 60 分: pm を code_development に変更し、
  //     90 分経過で 60 分超過の警告が出ることを確認（QA レビュー対応）。
  await query("UPDATE agent_definition_versions SET work_type = 'code_development' WHERE role = 'pm' AND status = 'active'");
  await query("UPDATE sessions SET started_at = NOW() - INTERVAL '90 minutes' WHERE id = 'session-pm'");
  assert.equal(await enforceUsageLimits(), 1, '経過 90 分で承認値 60 分（cloud×code_development）超過に警告');
  const pmCode = await one("SELECT prompt FROM interaction_requests WHERE session_id = 'session-pm' AND id LIKE 'request-usage-limit-%' AND state = 'open' ORDER BY created_at DESC");
  assert.match(pmCode.prompt, /上限 60 分（環境 cloud×作業種別 code_development）/, 'warning text asserts the approved cloud×code 60-minute cell');
  await resolveLimit('session-pm', 'running', 'NULL');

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
  assert.equal(usage.limits.warnedSessions, 3, 'engineer（マトリクス 480 分セル検証）、executive（240 分セル検証）、pm（30/5/120/60/無制限・60 分セル検証）が警告済み');
  assert.equal(usage.limits.overLimitActiveSessions, 1, 'pm のみ超過（cloud×code 60 分、started_at=-90 分）で、engineer は completed 解放・executive は started_at=NOW() で再起動済み');

  const dashboard = await (await routes.dashboardGet(new Request('http://127.0.0.1:3100/api/v1/dashboard'))).json();
  assert.ok(dashboard.usage, 'dashboard payload carries usage');
  assert.equal(dashboard.usage.toolCallsTotal, 1);
  assert.equal(dashboard.usage.interventions, 4);
  assert.ok(Number(dashboard.usage.avgWaitSeconds) >= 0);
  assert.ok(Number(dashboard.usage.activeSeconds) > 7200, 'active_seconds recorded at completion');

  // 7) Issue #69: クラウド LLM 月次予算（cost_jpy 台帳、UTC 暦月、既定 100,000 円）。
  //    先行セクションの台帳・集計アサートを決壊させないよう最後に検証する。
  //    当月の cost_jpy 記録が 1 件も無い間は「予算内」と扱わない（HR14-05: 未取得≠0）。
  //    前月の記録は当月集計に含めない（UTC 暦月窓の回帰検証: 窓が壊れて全期間集計でも検出できる値）。
  await query(
    `INSERT INTO usage_records (session_id, metric, quantity, source, evidence, occurred_at)
     VALUES ('session-pm', 'cost_jpy', 500_000, 'worker', '{"provider":"mock"}'::jsonb,
       (date_trunc('month', NOW() AT TIME ZONE 'UTC') - INTERVAL '1 second') AT TIME ZONE 'UTC')`,
  );
  assert.equal(await enforceBudgetLimits(), 0, '前月の記録のみでは強制しない（UTC 暦月窓）');
  assert.equal(await enforceBudgetLimits(), 0, 'cost_jpy 記録が無い場合は強制しない（HR14-05）');
  // 予算管理ルートの HTTP レベル検証（#118 繰り越し・QA 指摘）。
  // 承認者は MOCK_AUTH_ENABLED=true のフォールバック解決に依存する
  // （workflow-check.ts の TTL ルート検証と同じ前提。mock auth を切った環境では 401）。
  // recordCount は「当月の cost 記録が 0 件」と「記録済みで 0 円」を区別する値（HR14-05）。
  const budgetGet = await routes.budgetAdminGet(new Request('http://localhost/api/v1/admin/settings/budget'));
  assert.equal(budgetGet.status, 200, `GET /admin/settings/budget は 200（実際は ${budgetGet.status}）`);
  const budgetBody = await budgetGet.json();
  assert.equal(budgetBody.settings.source, 'default', 'GET は DB 未設定時に source=default を返す');
  assert.equal(budgetBody.settings.limitJpy, 100_000, 'GET は既定 100,000 円を返す');
  assert.equal(budgetBody.usage.recordCount, 0, '当月の cost_jpy 記録は 0 件（前月の記録は UTC 暦月窓で除外）');
  assert.equal(budgetBody.usage.usedJpy, 0, '当月の記録が無い間は無計測として 0 円');
  assert.equal(
    (await one("SELECT COUNT(*)::int AS n FROM audit_events WHERE action LIKE 'admin_budget%'")).n,
    0,
    'GET は読み取り専用で監査行を残さない',
  );
  await query(
    `INSERT INTO usage_records (session_id, metric, quantity, source, evidence)
     VALUES ('session-pm', 'cost_jpy', 100_001, 'worker', '{"provider":"mock"}'::jsonb)`,
  );
  assert.equal(await enforceBudgetLimits(), 1, '既定 100,000 円超過（100,001 円）で警告');
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-pm'")).state, 'waiting_approval');
  const budgetRequest = await one("SELECT id, prompt FROM interaction_requests WHERE session_id = 'session-pm' AND id LIKE 'request-budget-month-%' AND state = 'open'");
  assert.ok(budgetRequest);
  assert.match(budgetRequest.prompt, /クラウド LLM 月次予算 100000 円/, 'warning text shows the approved 100,000 JPY default');
  assert.match(budgetRequest.prompt, /100001 円を記録済み/, 'warning text shows the recorded spend');
  const budgetAudit = await one("SELECT details FROM audit_events WHERE action = 'cloud_budget_exceeded' AND target_id = 'session-pm'");
  assert.deepEqual([Number(budgetAudit.details.usedJpy), budgetAudit.details.limitJpy], [100_001, 100_000], 'audit records spend and limit');
  assert.ok((await one("SELECT summary FROM session_events WHERE session_id = 'session-pm' AND event_type = 'limit_reached' ORDER BY created_at DESC")).summary, 'limit_reached event recorded');
  // 警告保留中の再警告抑止（usage 警告と同じ dedup 方針）。
  assert.equal(await enforceBudgetLimits(), 0, 'open 警告がある間は再警告しない');

  // 管理画面（admin_settings）で上限を記録額と同額（境界値: 上限等額は警告しない）に引き上げると超過が解消する。
  await query(
    `INSERT INTO admin_settings (setting_key, setting_value, updated_by)
     VALUES ('budget.cloud_monthly_limit_jpy', '100001', 'usage-check')
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = '100001', updated_by = 'usage-check'`,
  );
  await query("UPDATE interaction_requests SET state = 'resolved', resolved_at = NOW() WHERE id = $1", [budgetRequest.id]);
  await query("UPDATE sessions SET state = 'running', version = version + 1 WHERE id = 'session-pm'");
  assert.equal(await enforceBudgetLimits(), 0, '上限を記録額と同額（100,001 円の境界値）に引き上げると警告しない');

  // 既定値に戻すと再警告する。人間の allow 判断で Session は running に戻り、
  // 上限据え置きなら次のループでも再警告される（自動継続ではない）。
  await query("DELETE FROM admin_settings WHERE setting_key = 'budget.cloud_monthly_limit_jpy'");
  assert.equal(await enforceBudgetLimits(), 1, '既定 100,000 円に戻すと再警告される');
  const budgetRequest2 = await one("SELECT id FROM interaction_requests WHERE session_id = 'session-pm' AND id LIKE 'request-budget-month-%' AND state = 'open'");
  // 再警告 interaction は新規作成なので version は 1（open の現在値）を expectedVersion に使う。
  assert.equal((await post(routes.decide, budgetRequest2.id, { expectedVersion: 1, decision: 'allow' })).status, 202);
  // 一回分だけ処理する: pm は Usage 上限超過中だが、判断系 command は両方の claim 除外をバイパスする。
  assert.equal(await processOne(), true, '判断系 command（allow）は予算超過中も claim される');
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-pm'")).state, 'running', 'allow で Session は running に戻る');
  assert.equal(await enforceBudgetLimits(), 1, '上限据え置きのままなら allow 後も再警告される（自動継続しない）');

  // 再度 open した警告を deny すると Session は blocked になる（fail-closed）。
  const budgetRequest3 = await one("SELECT id FROM interaction_requests WHERE session_id = 'session-pm' AND id LIKE 'request-budget-month-%' AND state = 'open'");
  assert.equal((await post(routes.decide, budgetRequest3.id, { expectedVersion: 1, decision: 'deny' })).status, 202);
  assert.equal(await processOne(), true, 'deny command も open 警告在有り claim される');
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-pm'")).state, 'blocked', 'deny keeps the session stopped');
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM audit_events WHERE action = 'cloud_budget_exceeded' AND target_id = 'session-pm'")).count, 3, 'three exceedances are audited');

  // claim 側除外: 予算超過で blocked の Session に対して、キュー待ちの判断系以外の
  // command（start_task）を claim しても自動進行復帰しない（PSE 指摘への回帰検証）。
  await query(
    `INSERT INTO commands (id, session_id, task_id, request_version, command_type, payload, payload_hash, idempotency_key, actor_id, state)
     VALUES ($1, 'session-pm', NULL, 0, 'start_task', '{}'::jsonb, 'usage-check-budget-claim', $1, 'usage-check', 'pending')`,
    [`cmd-budget-claim-${randomUUID()}`],
  );
  await query(
    `INSERT INTO outbox (command_id, status)
     SELECT id, 'pending' FROM commands WHERE idempotency_key LIKE 'cmd-budget-claim-%'`,
  );
  // deny 後は open 警告も判断系 command も無く、ブロック中の start_task のみ待ち。
  // 非判断系 command は claim 除外されるため処理対象は 0 件。
  assert.equal(await processOne(), false, '予算超過 blocked の Session では判断系以外の command を claim しない');
  assert.equal((await one("SELECT state FROM commands WHERE idempotency_key LIKE 'cmd-budget-claim-%'")).state, 'pending', '予算超過 blocked の Session の start_task command は claim されない');
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-pm'")).state, 'blocked', 'blocked は未判断 command では running に戻らない');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
