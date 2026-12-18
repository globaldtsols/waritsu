// Issue #40（PH10/M3・G3 実ランタイムゲート）はしご訓練: Strata live runtime driver の
// 振る舞い契約を「偽」OpenAI 互換サーバー（scripts/fake-openai-server.ts）に対して検証する。
// ⚠️ 偽バックエンドでの訓練であり、G3 実証の証拠ではない（実証は実オンプレ終端＋人間承認で実施）。
// 検証する契約:
//  S1 メインフロー: Tool 提案→自動承認しない→人間承認→実行→[COMPLETE]→枠解放・token usage 台帳
//  S2 Provider 失敗: 質問＋waiting_input、自動再試行しない、人間の回答後に同じ turn を再実行
//  S3 SIGKILL drill: 応答後・commit 前強制終了→台帳 commit なし→lease 過期後 reclaim→exactly-once
//  S4 クレーム競合: 他 driver の有効 lease を踏まない / lease 過期分は reclaim する
//  S5 turn 上限: 自動進行を止めて人間へ問う（課金暴走ガード）
//  S6 kill switch: 新規 Session 起動・tick・claim が止まり解除後に再開
//  S7 同一応答に並列 tool_calls: 先頭のみ提案・残り破棄（409 リープによる課金ループ禁止）
//  S8 finish_reason 欠落: 'stop' と仮定せず turn 失敗＋人間質問（fail-open 禁止）
//  S9 Provider 応答中に lease takeover: commit 前クレームフェンスで台帳を書かない
//  S13 Provider 応答なし（FI-L10）: provider_timeout で失敗・質問 1 件・自動再試行なし
// HR13: driver は decisions を呼ばず、API も承認者以外（operator・未認証）を拒否することを API 層で立証。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required');
  const databaseName = `agentstack_strata_${process.pid}`;
  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = '/postgres';
  const testUrl = new URL(sourceUrl);
  testUrl.pathname = `/${databaseName}`;
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  await admin.end();
  process.env.DATABASE_URL = testUrl.toString();
  // drill 中にこのプロセスへ import した driver の main() を走らせない（子プロセスのみ実走）。
  process.env.AGENTSTACK_STRATA_DRIVER_MAIN = 'false';
  // §9: 本 drill は test 専用 DB・偽バックエンドのみで test hook を使う（ゲート有効）。
  process.env.AGENTSTACK_ENABLE_TEST_HOOKS = '1';
  // §7: lease 過期した read turn の自動 reclaim（Tier0 で検証するモード）。
  process.env.AGENTSTACK_STRATA_AUTO_RECLAIM = 'read';
  process.env.AGENTSTACK_STRATA_TIMEOUT_MS = '5000';
  process.env.AGENTSTACK_KILL_SWITCH = ''; // 無条件クリア（EE 指摘 #5: 継承 '1' で driver 即死防止）
  delete process.env.AGENTSTACK_STRATA_MAX_TURNS;

  const { startFakeStrataServer } = await import('./fake-openai-server');
  const fake = await startFakeStrataServer();
  process.env.AGENTSTACK_STRATA_BASE_URL = fake.baseUrl;
  process.env.AGENTSTACK_STRATA_API_KEY = 'fake-drill-key';
  process.env.AGENTSTACK_STRATA_MODEL = 'strata-test';
  process.env.AGENTSTACK_SESSION_SECRET = 'drill-only-session-secret-0123456789-abcdefghijklmn';

  const children: ChildProcess[] = [];
  const childLogs: string[] = [];
  const { ensureDatabase, pool, query } = await import('../src/server/db');
  try {
    await ensureDatabase();
    await run(query, testUrl.toString(), fake, children, childLogs);
    console.log('Strata runtime checks passed (S1-S13): live driver proposes but never auto-approves (HR13 at API layer too), completes only via fenced commits with usage ledger, fails closed with human-gated same-turn retry, survives SIGKILL before commit with exactly-once reclaim, honors lease fencing and turn caps, obeys the kill switch, collapses parallel tool_calls to one proposal, treats missing finish_reason as failure, discards ledgers when a claim is taken over mid-flight, and fails a silent provider with provider_timeout without retrying (FI-L10).');
  } finally {
    for (const child of children) child.kill('SIGKILL');
    for (const log of childLogs) fs.rmSync(log, { force: true }); // EE 指摘 #6: 自 run のログのみ後片付け
    await fake.close().catch(() => undefined);
    await pool.end();
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await cleanup.end();
  }
}

async function run(
  query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[] }>,
  testUrl: string,
  fake: Awaited<typeof import('./fake-openai-server')>['startFakeStrataServer'] extends () => Promise<infer T> ? T : never,
  children: ChildProcess[],
  childLogs: string[],
) {
  const { processOne } = await import('../worker/process');
  const { runtimeConfig, strataTick, enforceTurnLimit } = await import('../worker/strata-runtime');
  const { signSession, SESSION_COOKIE_NAME } = await import('../src/server/auth');
  const routes = {
    start: (await import('../src/app/api/v1/tasks/[id]/start/route')).POST,
    decision: (await import('../src/app/api/v1/interactions/[id]/decisions/route')).POST,
    answer: (await import('../src/app/api/v1/interactions/[id]/answers/route')).POST,
  };
  const cfg = runtimeConfig();
  const one = async (text: string, values?: unknown[]) => (await query(text, values)).rows[0];
  const count = async (text: string, values?: unknown[]) => Number((await one(`SELECT COUNT(*)::int AS n FROM (${text}) q`, values)).n);

  async function call(handler: Handler, id: string, body: object, extra: { key?: string; cookie?: string } = {}) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Idempotency-Key': extra.key ?? randomUUID() };
    if (extra.cookie) headers.Cookie = extra.cookie;
    const response = await handler(new Request('http://localhost/api', { method: 'POST', headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
    return { status: response.status, body: await response.json() };
  }
  async function drain() { while (await processOne()) { /* claim できるだけ処理 */ } }
  async function waitFor(label: string, predicate: () => Promise<boolean>, timeoutMs = 20_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await predicate()) return;
      await sleep(100);
    }
    for (const f of fs.readdirSync('/tmp').filter((n) => n.startsWith(`strata-child-${process.pid}-`))) { // EE 指摘 #6: 自 run のログのみ
      console.error(`--- /tmp/${f} ---\n${fs.readFileSync(`/tmp/${f}`, 'utf8')}`);
    }
    throw new Error(`timeout waiting for ${label}`);
  }

  // --- setup: seed のデモ占用を解放し、枠 1・4 を live、枠 2・3 を mock 除外（manual）に切替 ---
  await query('UPDATE slot_reservations SET released_at = NOW() WHERE slot_number BETWEEN 1 AND 4 AND released_at IS NULL');
  await query(`UPDATE sessions SET state = 'completed', released_at = NOW(), termination_evidence = 'drill_setup_release'
               WHERE slot_number BETWEEN 1 AND 4 AND released_at IS NULL`);
  await query(`UPDATE agent_slots SET role = 'engineer', provider = 'strata_onprem', mode = 'live' WHERE slot_number IN (1, 4)`);
  await query(`UPDATE agent_slots SET provider = 'genspark_manual', mode = 'manual' WHERE slot_number IN (2, 3)`);
  for (const [slot, mode] of [[1, 'live'], [4, 'live'], [2, 'manual'], [3, 'manual']] as const) {
    await query(
      `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
       VALUES ('drill-operator', 'approver', 'slot_mode_switched', $1, $2::jsonb)`,
      [String(slot), JSON.stringify({ mode, drill: 'strata-runtime-check', reason: 'Issue #40 rehearsal' })],
    );
  }
  assert.equal(await count("SELECT 1 FROM audit_events WHERE action = 'slot_mode_switched'"), 4);

  async function newLiveSession(title: string): Promise<string> {
    const taskId = randomUUID();
    await query(
      `INSERT INTO tasks (id, title, status, priority, requirement_version_id, acceptance_criteria, assignee_role)
       VALUES ($1, $2, 'queued', '中', NULL, '', 'engineer')`,
      [taskId, title],
    );
    const started = await call(routes.start, taskId, {});
    assert.equal(started.status, 202, `${title}: start should be accepted`);
    const sessionId = (await one('SELECT id FROM sessions WHERE task_id = $1', [taskId])).id;
    await drain();
    assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'running', `${title}: session should be running`);
    return sessionId;
  }
  const events = (sessionId: string, type: string) => count('SELECT 1 FROM session_events WHERE session_id = $1 AND event_type = $2', [sessionId, type]);
  const strataUsage = async (sessionId: string) =>
    (await query(`SELECT metric, quantity::int AS quantity FROM usage_records WHERE session_id = $1 AND source = 'strata_runtime' ORDER BY metric, quantity`, [sessionId]))
      .rows as Array<{ metric: string; quantity: number }>;

  // driver 子プロセス実走用（S3 SIGKILL drill と S6b kill switch health drill で共有）。
  function spawnChild(env: Record<string, string>) {
    const logFile = `/tmp/strata-child-${process.pid}-${children.length}.log`; // EE 指摘 #6: pid で run 単位
    childLogs.push(logFile);
    const child = spawn(process.execPath, ['--import', 'tsx', 'worker/strata-runtime.ts'], {
      env: { ...process.env, AGENTSTACK_STRATA_DRIVER_MAIN: 'true', DATABASE_URL: testUrl, ...env },
      stdio: ['ignore', fs.openSync(logFile, 'w'), fs.openSync(logFile, 'a')],
    });
    children.push(child);
    const exited = new Promise<number | null>((resolve) => child.on('exit', resolve));
    return { child, exited };
  }

  // ---------- S1: メインフロー（提案→自動承認しない→人間承認→実行→完了・usage） ----------
  {
    const sessionId = await newLiveSession('Strata drill S1');
    fake.reset([
      { kind: 'tool', calls: [{ name: 'mock_ticket_update', arguments: { ticketId: 'DEMO-101', status: 'done', comment: 'drill S1' } }], usage: { prompt_tokens: 110, completion_tokens: 30 } },
      { kind: 'text', content: '作業完了。[COMPLETE]', usage: { prompt_tokens: 100, completion_tokens: 20 } },
    ]);
    const before = fake.stats().chatRequests;
    assert.equal(await strataTick(cfg), true, 'S1 tick should claim and run turn 1');
    const turn1 = await one('SELECT state, finish_reason, interaction_id, tool_calls::text AS calls FROM strata_turns WHERE session_id = $1 AND turn = 1', [sessionId]);
    assert.equal(turn1.state, 'completed');
    assert.equal(turn1.finish_reason, 'tool_calls');
    assert.equal(JSON.parse(turn1.calls).length, 1);
    const proposal = await one(`SELECT tc.id, tc.state, tc.interaction_id, i.kind
                                FROM tool_calls tc JOIN interaction_requests i ON i.id = tc.interaction_id
                                WHERE tc.session_id = $1`, [sessionId]);
    assert.equal(proposal.state, 'approval_pending');
    assert.equal(proposal.kind, 'permission');
    assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'waiting_approval');
    assert.equal(await count("SELECT 1 FROM usage_records WHERE session_id = $1 AND metric = 'tool_call_proposed'", [sessionId]), 1);
    // driver は絶対に自動承認しない: 複数 tick しても提案はそのまま、Provider 呼び出しも増えない
    assert.equal(await strataTick(cfg), false);
    await drain();
    assert.equal(await strataTick(cfg), false);
    assert.equal((await one('SELECT state FROM tool_calls WHERE id = $1', [proposal.id])).state, 'approval_pending');
    assert.equal(fake.stats().chatRequests, before + 1, 'waiting_approval must not trigger more provider calls');

    // HR13 強制: 承認 API は承認者以外を拒否（driver 経由でなくても API 層で fail-closed）
    const decisionBody = { expectedVersion: 1, decision: 'allow', reason: 'drill S1' };
    process.env.MOCK_AUTH_ENABLED = 'false';
    try {
      const anon = await call(routes.decision, proposal.interaction_id, decisionBody);
      assert.ok(anon.status >= 400, `unauthenticated decision must be rejected, got ${anon.status}`);
      const operatorCookie = `${SESSION_COOKIE_NAME}=${signSession({ id: 'ops-drill', role: 'operator' })}`;
      const operator = await call(routes.decision, proposal.interaction_id, decisionBody, { cookie: operatorCookie });
      assert.equal(operator.status, 403, 'operator role must not approve');
    } finally {
      process.env.MOCK_AUTH_ENABLED = 'true';
    }
    const human = await call(routes.decision, proposal.interaction_id, decisionBody);
    assert.ok(human.status < 300, `approver decision should be accepted, got ${human.status}`);
    await drain();
    assert.equal((await one('SELECT state FROM tool_calls WHERE id = $1', [proposal.id])).state, 'succeeded');
    assert.equal((await one("SELECT status FROM mock_tickets WHERE ticket_id = 'DEMO-101'")).status, 'done');
    assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'running');
    assert.equal(await count("SELECT 1 FROM audit_events WHERE action = 'runtime_delivery_observed' AND target_id IN (SELECT id FROM commands WHERE session_id = $1)", [sessionId]), 2);

    assert.equal(await strataTick(cfg), true, 'S1 tick should run turn 2');
    const last = fake.stats().requests.at(-1)!;
    assert.equal(last.toolChoice, 'auto');
    assert.deepEqual(last.tools, ['mock_ticket_update']);
    assert.ok(last.messages.some((m) => m.content.includes('[Tool提案]')), 'transcript must include tool proposal');
    assert.ok(last.messages.some((m) => m.content.includes('[Tool結果]') && m.content.includes('succeeded')), 'transcript must include resolved tool outcome');
    const turn2 = await one('SELECT state, finish_reason FROM strata_turns WHERE session_id = $1 AND turn = 2', [sessionId]);
    assert.equal(turn2.state, 'completed');
    const session = await one("SELECT state, termination_evidence, released_at, task_id FROM sessions WHERE id = $1", [sessionId]);
    assert.equal(session.state, 'cancel_requested', '[COMPLETE] requests completion, worker releases the slot');
    assert.ok(session.released_at === null);
    assert.equal(await count("SELECT 1 FROM commands WHERE session_id = $1 AND command_type = 'complete_session' AND payload->>'source' = 'strata_runtime'", [sessionId]), 1);
    assert.equal(await count("SELECT 1 FROM audit_events WHERE action = 'strata_completion_requested' AND target_id = $1", [sessionId]), 1);
    const usage = await strataUsage(sessionId);
    // tool_call_proposed も source='strata_runtime' で帰属する（CTO/EE 指摘 #3・'tokens' < 'tool_call'）。
    assert.deepEqual(usage.map((u) => `${u.metric}:${u.quantity}`), ['tokens_completion:20', 'tokens_completion:30', 'tokens_prompt:100', 'tokens_prompt:110', 'tool_call_proposed:1']);
    await drain();
    const done = await one('SELECT state, termination_evidence, released_at FROM sessions WHERE id = $1', [sessionId]);
    assert.equal(done.state, 'completed');
    assert.equal(done.termination_evidence, 'strata_runtime_completed');
    assert.ok(done.released_at);
    for (const type of ['runtime_tool_proposed', 'runtime_complete_requested', 'runtime_turn_completed']) {
      assert.ok(await events(sessionId, type) >= 1, `S1 missing event ${type}`);
    }
  }

  // ---------- S2: Provider 失敗→自動再試行しない→人間回答後に同じ turn 再実行 ----------
  {
    const sessionId = await newLiveSession('Strata drill S2');
    fake.reset([{ kind: 'status', status: 500 }]);
    const before = fake.stats().chatRequests;
    assert.equal(await strataTick(cfg), true, 'S2 tick should attempt turn 1');
    const failed = await one('SELECT state, reason FROM strata_turns WHERE session_id = $1 AND turn = 1', [sessionId]);
    assert.equal(failed.state, 'failed');
    assert.equal(failed.reason, 'provider_error_500');
    assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'waiting_input');
    const question = await one("SELECT id, kind FROM interaction_requests WHERE session_id = $1 AND kind = 'question'", [sessionId]);
    assert.ok(question);
    assert.equal((await strataUsage(sessionId)).length, 0, 'failed provider call must not fabricate usage');
    // 自動再試行禁止: tick しても Provider 呼び出しは増えない
    assert.equal(await strataTick(cfg), false);
    assert.equal(await strataTick(cfg), false);
    await drain();
    assert.equal(fake.stats().chatRequests, before + 1, 'no automatic provider retry after failure');
    // 人間の回答 → 同じ turn を再実行（turn 2 を作らない）
    const answered = await call(routes.answer, question.id, { expectedVersion: 1, answer: '同じ turn の再実行を承認' });
    assert.ok(answered.status < 300, `human answer should be accepted, got ${answered.status}`);
    await drain();
    assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'running');
    fake.reset([{ kind: 'text', content: '再実行成功 [COMPLETE]', usage: { prompt_tokens: 50, completion_tokens: 10 } }]);
    assert.equal(await strataTick(cfg), true, 'S2 retry tick');
    assert.ok(fake.stats().requests.at(-1)!.messages.some((m) => m.content.includes('人間の回答')), 'retry transcript must include the human answer');
    const retried = await one('SELECT state FROM strata_turns WHERE session_id = $1 AND turn = 1', [sessionId]);
    assert.equal(retried.state, 'completed', 'the SAME turn (not a new turn) must be re-executed');
    assert.equal(await count('SELECT 1 FROM strata_turns WHERE session_id = $1', [sessionId]), 1);
    assert.ok(await events(sessionId, 'runtime_turn_reclaimed') >= 1);
    await drain();
    assert.equal((await one('SELECT termination_evidence FROM sessions WHERE id = $1', [sessionId])).termination_evidence, 'strata_runtime_completed');
  }

  // ---------- S3: SIGKILL drill（応答後・commit 前強制終了→無 commit→reclaim→exactly-once） ----------
  {
    const sessionId = await newLiveSession('Strata drill S3');
    fake.reset([{ kind: 'text', content: 'drill 応答（commit 前に殺される）', usage: { prompt_tokens: 999, completion_tokens: 999 } }]);
    const before = fake.stats().chatRequests;
    // timeout < lease×1000 は driver 起動時検証（EE 指摘 #2）。応答後ハングは fetch 時間外なので 1.5s で成立。
    // §8 式2: 4H ≤ L×1000（L=2s）なので heartbeat は 500ms に縮小。
    // Issue #159(e) 正向制御: kill switch 非発動では起動時プローブが従来どおり走る。
    const modelsBefore = fake.stats().modelsRequests;
    const child1 = spawnChild({ AGENTSTACK_STRATA_TEST_HANG_AFTER_CALL_MS: '4000', AGENTSTACK_STRATA_LEASE_SECONDS: '2', AGENTSTACK_STRATA_HEARTBEAT_MS: '500', AGENTSTACK_STRATA_TIMEOUT_MS: '1500', STRATA_HEALTH_PORT: '3103' });
    await waitFor('S3 child provider call', async () => fake.stats().chatRequests > before);
    assert.equal(fake.stats().modelsRequests, modelsBefore + 1, 'running driver must still probe provider models at startup');
    await sleep(300); // 応答受信後・commit 前のはず
    child1.child.kill('SIGKILL');
    await child1.exited;
    const inFlight = await one('SELECT state FROM strata_turns WHERE session_id = $1 AND turn = 1', [sessionId]);
    assert.equal(inFlight.state, 'in_progress', 'killed driver must not have committed the turn');
    assert.equal((await strataUsage(sessionId)).length, 0, 'killed driver must not have recorded usage');
    assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'running');
    assert.equal(await events(sessionId, 'runtime_turn_completed'), 0);
    assert.equal(fake.stats().chatRequests, before + 1, 'exactly one provider call was in flight');
    // lease 過期後は他 driver が reclaim し、同じ turn を exactly-once で完了させる
    fake.reset([{ kind: 'text', content: 'reclaim 後完了 [COMPLETE]', usage: { prompt_tokens: 70, completion_tokens: 20 } }]);
    const child2 = spawnChild({ AGENTSTACK_STRATA_LEASE_SECONDS: '2', AGENTSTACK_STRATA_HEARTBEAT_MS: '500', AGENTSTACK_STRATA_TIMEOUT_MS: '1500', STRATA_HEALTH_PORT: '3103' });
    await waitFor('S3 session release', async () => (await one('SELECT released_at FROM sessions WHERE id = $1', [sessionId])).released_at !== null);
    child2.child.kill('SIGTERM');
    await child2.exited;
    assert.ok(await events(sessionId, 'runtime_turn_reclaimed') >= 1, 'S3 must reclaim the orphaned turn');
    assert.equal(await count("SELECT 1 FROM strata_turns WHERE session_id = $1 AND state = 'completed'", [sessionId]), 1, 'the turn must settle exactly once');
    assert.deepEqual(await strataUsage(sessionId), [{ metric: 'tokens_completion', quantity: 20 }, { metric: 'tokens_prompt', quantity: 70 }], 'usage from the killed call must never leak');
    assert.equal((await one('SELECT termination_evidence FROM sessions WHERE id = $1', [sessionId])).termination_evidence, 'strata_runtime_completed');
  }

  // ---------- S4: lease fencing（他 driver の有効 lease を踏まない／過期分は reclaim） ----------
  {
    const sessionId = await newLiveSession('Strata drill S4');
    await query(
      `INSERT INTO strata_turns (id, session_id, turn, state, claim_token, claimed_at, lease_seconds, model,
                                 lease_epoch, heartbeat_at, lease_until, attempt_deadline, effect_class)
       VALUES ($1 || ':1', $1, 1, 'in_progress', 'manual-competitor', NOW(), 600, 'strata-test',
               1, NOW(), NOW() + INTERVAL '600 seconds', NOW() + INTERVAL '600 seconds', 'read')`,
      [sessionId],
    );
    const before = fake.stats().chatRequests;
    assert.equal(await strataTick(cfg), false, 'a fresh competitor claim must be untouchable');
    assert.equal(fake.stats().chatRequests, before);
    await query(`UPDATE strata_turns SET claimed_at = NOW() - INTERVAL '5 seconds', lease_seconds = 2,
                 lease_until = NOW() - INTERVAL '5 seconds' WHERE session_id = $1`, [sessionId]);
    fake.reset([{ kind: 'text', content: 'reclaim 完了 [COMPLETE]', usage: { prompt_tokens: 60, completion_tokens: 15 } }]);
    assert.equal(await strataTick(cfg), true, 'expired lease must be reclaimable');
    assert.ok(await events(sessionId, 'runtime_turn_reclaimed') >= 1);
    await drain();
    assert.equal((await one('SELECT termination_evidence FROM sessions WHERE id = $1', [sessionId])).termination_evidence, 'strata_runtime_completed');
  }

  // ---------- S5: turn 上限（自動進行を止め人間へ問う・課金暴走ガード） ----------
  {
    const sessionId = await newLiveSession('Strata drill S5');
    const capped = { ...cfg, maxTurns: 1 };
    fake.reset([{ kind: 'text', content: '部分結果（終了宣言なし）', usage: { prompt_tokens: 40, completion_tokens: 5 } }]);
    const before = fake.stats().chatRequests;
    assert.equal(await strataTick(capped), true, 'S5 turn 1 runs');
    assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'running');
    assert.equal(await strataTick(capped), false, 'turn cap must stop claiming');
    assert.equal(await enforceTurnLimit(capped), 1, 'turn cap escalation opens exactly one question');
    assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'waiting_input');
    assert.equal(await enforceTurnLimit(capped), 0, 'escalation must not duplicate');
    assert.equal(await strataTick(capped), false);
    assert.equal(fake.stats().chatRequests, before + 1, 'no provider calls beyond the cap');
    assert.ok((await one("SELECT title FROM interaction_requests WHERE session_id = $1 AND kind = 'question'", [sessionId])).title.includes('turn上限'));
  }

  // ---------- S6: kill switch（起動・tick・claim 停止→解除で再開） ----------
  {
    const taskId = randomUUID();
    await query(
      `INSERT INTO tasks (id, title, status, priority, requirement_version_id, acceptance_criteria, assignee_role)
       VALUES ($1, 'Strata drill S6', 'queued', '中', NULL, '', 'engineer')`,
      [taskId],
    );
    process.env.AGENTSTACK_KILL_SWITCH = '1';
    try {
      const blocked = await call(routes.start, taskId, {});
      assert.equal(blocked.status, 503, 'starting new sessions is refused while kill switch is active');
    } finally {
      delete process.env.AGENTSTACK_KILL_SWITCH;
    }
    assert.equal((await call(routes.start, taskId, {})).status, 202, 'start resumes after kill switch release');
    const sessionId = (await one('SELECT id FROM sessions WHERE task_id = $1', [taskId])).id;
    await drain();
    fake.reset([{ kind: 'text', content: 'kill switch 解除後 [COMPLETE]', usage: { prompt_tokens: 30, completion_tokens: 8 } }]);
    const before = fake.stats().chatRequests;
    process.env.AGENTSTACK_KILL_SWITCH = '1';
    try {
      assert.equal(await strataTick(cfg), false, 'tick must halt while kill switch is active');
      assert.equal(await processOne(), false, 'claim must halt while kill switch is active');
      assert.equal(fake.stats().chatRequests, before, 'no provider calls while killed');
    } finally {
      delete process.env.AGENTSTACK_KILL_SWITCH;
    }
    assert.equal(await strataTick(cfg), true, 'tick resumes after release');
    await drain();
    assert.equal((await one('SELECT termination_evidence FROM sessions WHERE id = $1', [sessionId])).termination_evidence, 'strata_runtime_completed');
  }

  // ---------- S6b: kill switch 発動中の driver /health は 503（EE minor・監視可能） ----------
  // プロセス存活 ≠ claim 進行。監視が kill switch 停止を検知できる health にする。
  // Issue #159(e): 停止中 driver は起動時 provider プローブ（GET /models）にも通信しない。
  // Issue #159(f): liveness（/health/live は常に 200）と停止状態（/health は 503）を分離。
  //   待ち受けは AGENTSTACK_HEALTH_BIND_ADDRESS=0.0.0.0 で起動し、env 上書きと
  //   127.0.0.1 経由の probe 到達性の両方を確認する。
  {
    const modelsBefore = fake.stats().modelsRequests;
    const killed = spawnChild({ AGENTSTACK_KILL_SWITCH: '1', AGENTSTACK_HEALTH_BIND_ADDRESS: '0.0.0.0', STRATA_HEALTH_PORT: '3105' });
    try {
      const probe = async () => {
        try { return await fetch('http://127.0.0.1:3105/health'); } catch { return null; }
      };
      await waitFor('killed driver health endpoint up', async () => (await probe()) !== null);
      const res = await probe();
      assert.equal(res?.status, 503, 'driver /health must report 503 while kill switch active');
      const body = await res?.json() as Record<string, unknown>;
      assert.equal(body.killSwitch, true, 'health body exposes killSwitch state');
      assert.equal(fake.stats().modelsRequests, modelsBefore, 'halted driver must not probe provider models at startup');
      const live = await fetch('http://127.0.0.1:3105/health/live');
      assert.equal(live.status, 200, 'driver /health/live must stay 200 while kill switch active (liveness separation)');
      assert.deepEqual(await live.json(), { status: 'live' }, 'liveness body must not evaluate kill switch state');
    } finally {
      killed.child.kill('SIGTERM');
      await killed.exited;
    }
  }

  // ---------- S6c: kill switch 発動中の mock worker /health も 503（EE R5 minor・driver と対称） ----------
  // 監視が HTTP ステータスだけで kill switch 停止を検知できることを両プロセスで担保する。
  {
    const logFile = `/tmp/strata-worker-${process.pid}.log`;
    childLogs.push(logFile);
    const workerChild = spawn(process.execPath, ['--import', 'tsx', 'worker/index.ts'], {
      env: { ...process.env, DATABASE_URL: testUrl, AGENTSTACK_KILL_SWITCH: '1', WORKER_HEALTH_PORT: '3106' },
      stdio: ['ignore', fs.openSync(logFile, 'w'), fs.openSync(logFile, 'a')],
    });
    children.push(workerChild);
    const workerExited = new Promise<number | null>((resolve) => workerChild.on('exit', resolve));
    try {
      const probeWorker = async () => {
        try { return await fetch('http://127.0.0.1:3106/health'); } catch { return null; }
      };
      await waitFor('killed worker health endpoint up', async () => (await probeWorker()) !== null);
      const res = await probeWorker();
      assert.equal(res?.status, 503, 'worker /health must report 503 while kill switch active');
      const body = await res?.json() as Record<string, unknown>;
      assert.equal(body.killSwitch, true, 'worker health body exposes killSwitch state');
      assert.equal(body.running, 'claiming_halted', 'worker health body reports claiming halted');
      // Issue #159(f): liveness と停止状態の分離（driver と対称に mock workerでも担保）。
      const live = await fetch('http://127.0.0.1:3106/health/live');
      assert.equal(live.status, 200, 'worker /health/live must stay 200 while kill switch active');
      assert.deepEqual(await live.json(), { status: 'live' }, 'worker liveness body must not evaluate kill switch state');
    } finally {
      workerChild.kill('SIGTERM');
      await workerExited;
    }
  }

  // ---------- S7: 同一応答に並列 tool_calls（先頭のみ提案・残り破棄・409 ループ禁止） ----------
  {
    const sessionId = await newLiveSession('Strata drill S7');
    fake.reset([
      { kind: 'tool', calls: [
        { name: 'mock_ticket_update', arguments: { ticketId: 'DEMO-101', status: 'in_progress', comment: 'S7 first' } },
        { name: 'mock_ticket_update', arguments: { ticketId: 'DEMO-101', status: 'in_progress', comment: 'S7 discarded-2' } },
        { name: 'mock_ticket_update', arguments: { ticketId: 'DEMO-101', status: 'in_progress', comment: 'S7 discarded-3' } },
      ], usage: { prompt_tokens: 120, completion_tokens: 40 } },
      { kind: 'text', content: '破棄分確認済み。[COMPLETE]', usage: { prompt_tokens: 100, completion_tokens: 15 } },
    ]);
    const before = fake.stats().chatRequests;
    assert.equal(await strataTick(cfg), true, 'S7 tick should propose the first call only');
    assert.equal(await count('SELECT 1 FROM tool_calls WHERE session_id = $1', [sessionId]), 1, 'exactly one proposal must land for 3 parallel calls');
    assert.equal(await events(sessionId, 'runtime_tool_proposed'), 1);
    assert.equal(await events(sessionId, 'runtime_tool_calls_discarded'), 1, 'discarded parallel calls must be recorded once');
    const turn1 = await one('SELECT state, finish_reason, tool_calls::text AS calls FROM strata_turns WHERE session_id = $1 AND turn = 1', [sessionId]);
    assert.equal(turn1.state, 'completed', 'the turn itself settles completed with the single proposal');
    assert.equal(turn1.finish_reason, 'tool_calls');
    assert.equal(JSON.parse(turn1.calls).length, 1);
    const proposal = await one('SELECT id, interaction_id, arguments::text AS a FROM tool_calls WHERE session_id = $1', [sessionId]);
    assert.ok(JSON.parse(proposal.a).comment === 'S7 first', 'the first call must be the one proposed');
    assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'waiting_approval');
    assert.equal(await strataTick(cfg), false);
    assert.equal(fake.stats().chatRequests, before + 1, 'second/third calls must not cause 409-retry provider loops');
    const human = await call(routes.decision, proposal.interaction_id, { expectedVersion: 1, decision: 'allow', reason: 'drill S7' });
    assert.ok(human.status < 300, `approver decision should be accepted, got ${human.status}`);
    await drain();
    assert.equal((await one('SELECT state FROM tool_calls WHERE id = $1', [proposal.id])).state, 'succeeded');
    assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'running');
    assert.equal(await strataTick(cfg), true, 'S7 turn 2 runs after approval');
    await drain();
    assert.equal((await one('SELECT termination_evidence FROM sessions WHERE id = $1', [sessionId])).termination_evidence, 'strata_runtime_completed');
  }

  // ---------- S8: finish_reason 欠落応答（'stop' と仮定せず turn 失敗・fail-open 禁止） ----------
  {
    const sessionId = await newLiveSession('Strata drill S8');
    fake.reset([{ kind: 'text', content: 'finish_reason 欠落応答', usage: {}, finishReason: null }]);
    const before = fake.stats().chatRequests;
    assert.equal(await strataTick(cfg), true, 'S8 tick claims and calls provider');
    const turn = await one('SELECT state, reason FROM strata_turns WHERE session_id = $1 AND turn = 1', [sessionId]);
    assert.equal(turn.state, 'failed');
    assert.equal(turn.reason, 'finish_reason_none', 'missing finish_reason must not be assumed stop');
    assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'waiting_input');
    assert.equal((await strataUsage(sessionId)).length, 0, 'no token observed in the response means no fabricated usage');
    assert.equal(await count('SELECT 1 FROM tool_calls WHERE session_id = $1', [sessionId]), 0);
    assert.equal(await strataTick(cfg), false);
    assert.equal(fake.stats().chatRequests, before + 1, 'no automatic provider retry after missing finish_reason');
    const question = await one("SELECT id FROM interaction_requests WHERE session_id = $1 AND kind = 'question'", [sessionId]);
    assert.ok(question, 'failed turn must open a human question');
    const answered = await call(routes.answer, question.id, { expectedVersion: 1, answer: '同じ turn の再実行を承認' });
    assert.ok(answered.status < 300, `human answer should be accepted, got ${answered.status}`);
    await drain();
    fake.reset([{ kind: 'text', content: '再実行成功 [COMPLETE]', usage: { prompt_tokens: 20, completion_tokens: 5 } }]);
    assert.equal(await strataTick(cfg), true, 'S8 retry tick');
    assert.equal((await one('SELECT state FROM strata_turns WHERE session_id = $1 AND turn = 1', [sessionId])).state, 'completed', 'the SAME turn must be re-executed');
    await drain();
    assert.equal((await one('SELECT termination_evidence FROM sessions WHERE id = $1', [sessionId])).termination_evidence, 'strata_runtime_completed');
  }

  // ---------- S9: Provider 応答中に lease takeover（commit 前フェンスで台帳を書かない） ----------
  {
    const sessionId = await newLiveSession('Strata drill S9');
    fake.reset([{ kind: 'tool', calls: [{ name: 'mock_ticket_update', arguments: { ticketId: 'DEMO-101', status: 'done', comment: 'S9 loser' } }], usage: { prompt_tokens: 80, completion_tokens: 16 } }]);
    const before = fake.stats().chatRequests;
    process.env.AGENTSTACK_STRATA_TEST_HANG_AFTER_CALL_MS = '800';
    let tick: Promise<boolean> | null = null;
    try {
      tick = strataTick(cfg);
      await waitFor('S9 provider call', async () => fake.stats().chatRequests > before);
      await sleep(150); // ハング中: commit はまだ
      // fence は lease_epoch + lease_until（DB clock）判定。takeover は epoch を進めて lease を更新する。
      await query(`UPDATE strata_turns SET claim_token = 'takeover', claimed_at = NOW(), lease_seconds = 600,
                   lease_epoch = lease_epoch + 1, heartbeat_at = NOW(),
                   lease_until = NOW() + INTERVAL '600 seconds', attempt_deadline = NOW() + INTERVAL '600 seconds'
                   WHERE session_id = $1 AND turn = 1`, [sessionId]);
      assert.equal(await tick, false, 'losing the claim must fail closed at the commit-time claim fence');
    } finally {
      delete process.env.AGENTSTACK_STRATA_TEST_HANG_AFTER_CALL_MS;
    }
    const turn = await one('SELECT state, claim_token FROM strata_turns WHERE session_id = $1 AND turn = 1', [sessionId]);
    assert.equal(turn.state, 'in_progress', 'the turn stays owned by the takeover');
    assert.equal(turn.claim_token, 'takeover');
    assert.equal(await count('SELECT 1 FROM tool_calls WHERE session_id = $1', [sessionId]), 0, 'the losing driver must not write the proposal ledger');
    assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'running', 'session must not be flipped to waiting_approval by the loser');
    assert.equal((await strataUsage(sessionId)).length, 0, 'the losing driver must not record usage');
    assert.equal(await events(sessionId, 'runtime_tool_proposed'), 0);
    assert.equal(await events(sessionId, 'runtime_turn_completed'), 0);
    // assert 完了後の後始末: この session は running のまま live 枠を占有するため解放する
    // （さもなくば S13 が空き枠を得られず start が 202 queued になる）。
    await query('UPDATE sessions SET state = \'completed\', released_at = NOW(), termination_evidence = \'drill_cleanup\' WHERE id = $1', [sessionId]);
    await query('UPDATE slot_reservations SET released_at = NOW() WHERE session_id = $1 AND released_at IS NULL', [sessionId]);
  }

  // ---------- S13: FI-L10 Provider 応答なし（タイムアウト）→ fail closed・自動再試行なし ----------
  {
    const sessionId = await newLiveSession('Strata drill S13');
    fake.reset([{ kind: 'hang' }]);
    const before = fake.stats().chatRequests;
    const slowCfg = { ...cfg, timeoutMs: 800 };
    assert.equal(await strataTick(slowCfg), true, 'S13 tick claims and attempts turn 1');
    const turn = await one('SELECT state, reason FROM strata_turns WHERE session_id = $1 AND turn = 1', [sessionId]);
    assert.equal(turn.state, 'failed', 'provider 応答なしは turn 失敗で確定する');
    assert.equal(turn.reason, 'provider_timeout');
    assert.equal((await one('SELECT state FROM sessions WHERE id = $1', [sessionId])).state, 'waiting_input');
    assert.equal(await count("SELECT 1 FROM interaction_requests WHERE session_id = $1 AND kind = 'question'", [sessionId]), 1, '質問はちょうど 1 件（自動再提案なし）');
    assert.equal(await strataTick(slowCfg), false, 'no automatic retry after provider timeout');
    assert.equal(fake.stats().chatRequests, before + 1, 'exactly one provider call for the timed-out turn');
    assert.equal((await strataUsage(sessionId)).length, 0, 'timed-out call must not record usage');
  }

  assert.equal(fake.stats().exhausted, 0, 'no scripted call left the fake queue exhausted (no unscripted provider traffic)');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
