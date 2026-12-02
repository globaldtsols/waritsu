import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

// PH10/G3: kill switch 契約試験。AGENTSTACK_KILL_SWITCH=1|true で
// ランタイム側の自動進行（ワーカーの claim・新規 Session 起動）だけが止まり、
// 保留コマンドとセッション状態が損なわれずに再開できることを検証する。
async function main() {
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required');
  const databaseName = `agentstack_kill_${process.pid}`;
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
    console.log('Kill switch checks passed: claiming halted while active, queued commands survive intact and resume after release, new session start rejected 503 while active and accepted 202 after release, test hooks gated (FI-G01: ungated hook env refuses startup, faultInjection 400 with zero ledger writes, gated startup audits one row).');
  } finally {
    await pool.end();
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await cleanup.end();
  }
}

type Query = (text: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[] }>;

async function run(query: Query) {
  const { processOne } = await import('../worker/process');
  const { killSwitchActive } = await import('../src/server/kill-switch');
  const start = (await import('../src/app/api/v1/tasks/[id]/start/route')).POST;
  const toolCalls = (await import('../src/app/api/v1/sessions/[id]/tool-calls/route')).POST;
  const one = async (text: string, values?: unknown[]) => (await query(text, values)).rows[0];

  async function post(handler: (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>, id: string) {
    const request = new Request('http://localhost/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
      body: JSON.stringify({}),
    });
    const response = await handler(request, { params: Promise.resolve({ id }) });
    return { status: response.status, body: await response.json() };
  }

  async function propose(handler: typeof toolCalls, sessionId: string, body: Record<string, unknown>) {
    const request = new Request('http://localhost/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
      body: JSON.stringify(body),
    });
    const response = await handler(request, { params: Promise.resolve({ id: sessionId }) });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  }

  // 1) kill switch ON: claim が止まり、保留コマンドは pending のまま損なわれない。
  process.env.AGENTSTACK_KILL_SWITCH = '1';
  assert.equal(killSwitchActive(), true);
  await query(
    `INSERT INTO commands (id, session_id, command_type, payload, payload_hash, idempotency_key, actor_id, state)
     VALUES ('cmd-kill-check', 'session-engineer', 'start_task', '{"source":"kill_check"}'::jsonb, 'kill-check', 'kill-check', 'kill-check', 'pending')`,
  );
  await query("INSERT INTO outbox (command_id) VALUES ('cmd-kill-check')");
  assert.equal(await processOne(), false, 'no claim while kill switch active');
  assert.equal((await one("SELECT status FROM outbox WHERE command_id = 'cmd-kill-check'")).status, 'pending');
  assert.equal((await one("SELECT state FROM commands WHERE id = 'cmd-kill-check'")).state, 'pending');

  // 2) kill switch ON: 新規 Session 起動 API は 503 で拒否（Task 状態も不変）。
  const blocked = await post(start, 'task-queue');
  assert.equal(blocked.status, 503);
  assert.match(blocked.body.error, /Kill switch/);
  assert.equal((await one("SELECT status FROM tasks WHERE id = 'task-queue'")).status, 'queued');

  // 3) kill switch OFF: 同一プロセスで即時再開。保留コマンドがそのまま処理される。
  process.env.AGENTSTACK_KILL_SWITCH = '0';
  assert.equal(killSwitchActive(), false);
  let worked = false;
  while (await processOne()) worked = true;
  assert.ok(worked, 'claim resumes right after release');
  assert.equal((await one("SELECT state FROM commands WHERE id = 'cmd-kill-check'")).state, 'delivered_observed');

  // 4) kill switch OFF: 新規 Session 起動 API が通常応答（全枠稼働中の seed では 202 キュー保持）。
  const started = await post(start, 'task-queue');
  assert.equal(started.status, 202);
  assert.ok(started.body.sessionId || started.body.state === 'queued', 'task starts or is queued, never 503');

  // 5) FI-G01（§9 / §12 test:kill 軽量版）: test hook は AGENTSTACK_ENABLE_TEST_HOOKS=1 のときだけ。
  //    ゲート無く hook 環境変数が設定されても（ワーカー起動拒否・API 400・台帳サイドエフェクトゼロ）。
  const { assertTestHooksAllowed, testHooksEnabled } = await import('../src/server/test-hooks');
  assert.throws(() => assertTestHooksAllowed({ AGENTSTACK_WORKER_TEST_HANG_MS: '10' }),
    /AGENTSTACK_ENABLE_TEST_HOOKS/, 'hook env without gate must throw');
  assert.throws(() => assertTestHooksAllowed({ AGENTSTACK_STRATA_TEST_HANG_AFTER_CALL_MS: '10' }),
    /AGENTSTACK_ENABLE_TEST_HOOKS/, 'strata hook env without gate must throw');
  assert.doesNotThrow(() => assertTestHooksAllowed({
    AGENTSTACK_ENABLE_TEST_HOOKS: '1', NODE_ENV: 'test', AGENTSTACK_WORKER_TEST_HANG_MS: '10',
  }), 'gate + test env is allowed');
  assert.throws(() => assertTestHooksAllowed({
    AGENTSTACK_ENABLE_TEST_HOOKS: '1', NODE_ENV: 'production', AGENTSTACK_WORKER_TEST_HANG_MS: '10',
  }), /production|NODE_ENV/, 'hooks must be refused in production');
  assert.throws(() => assertTestHooksAllowed({
    AGENTSTACK_ENABLE_TEST_HOOKS: '1', NODE_ENV: 'test',
  }, 'https://strata.example.com'), /loopback|127\.0\.0\.1|localhost/, 'hooks must be refused for non-loopback base URL');
  assert.doesNotThrow(() => assertTestHooksAllowed({
    AGENTSTACK_ENABLE_TEST_HOOKS: '1', NODE_ENV: 'test',
  }, 'http://127.0.0.1:9099'), 'loopback base URL is allowed');
  assert.equal(testHooksEnabled({ AGENTSTACK_ENABLE_TEST_HOOKS: '1' }), true);
  assert.equal(testHooksEnabled({ AGENTSTACK_ENABLE_TEST_HOOKS: '0' }), false);
  assert.equal(testHooksEnabled({}), false);

  const counts = async () => ({
    toolCalls: (await one('SELECT COUNT(*)::int AS n FROM tool_calls')).n,
    interactions: (await one('SELECT COUNT(*)::int AS n FROM interaction_requests')).n,
    usage: (await one('SELECT COUNT(*)::int AS n FROM usage_records')).n,
    events: (await one("SELECT COUNT(*)::int AS n FROM session_events WHERE event_type LIKE 'runtime_%'")).n,
  });

  // 5a) ゲート無しで hook 環境変数のみ: ワーカー起動は即座に失敗（無視して稼働しない）。
  const ungated = await new Promise<{ code: number | null; signal: string | null }>((resolve) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'worker/index.ts'], {
      env: {
        ...process.env,
        AGENTSTACK_WORKER_TEST_HANG_MS: '100',
        AGENTSTACK_ENABLE_TEST_HOOKS: '',
        WORKER_HEALTH_PORT: '3981',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const timer = setTimeout(() => { child.kill('SIGKILL'); }, 15_000);
    child.on('error', () => { clearTimeout(timer); resolve({ code: -1, signal: 'spawn-error' }); });
    child.on('exit', (code, signal) => { clearTimeout(timer); resolve({ code, signal }); });
  });
  assert.ok(
    (ungated.code !== null && ungated.code !== 0) || (ungated.signal !== null && ungated.signal !== 'SIGKILL'),
    `ungated worker must refuse startup quickly (code=${String(ungated.code)} signal=${String(ungated.signal)})`);

  // 5b) API faultInjection: ゲート無しは 'outcome_unknown' を 400 で拒否、台帳は完全に不変。
  delete process.env.AGENTSTACK_ENABLE_TEST_HOOKS;
  const before = await counts();
  const rejected = await propose(toolCalls, 'session-engineer', {
    toolName: 'mock_ticket_update',
    arguments: { ticketId: 'DEMO-101', status: 'done' },
    faultInjection: 'outcome_unknown',
  });
  assert.equal(rejected.status, 400, `ungated faultInjection must be 400, got ${JSON.stringify(rejected.body)}`);
  const after = await counts();
  assert.deepEqual(after, before, 'rejected faultInjection must leave zero ledger side effects');

  // 5c) live 枠はゲート有効でも常に faultInjection 400（本番枠ではフォールト注入不能）。
  await query("UPDATE agent_slots SET mode = 'live' WHERE slot_number = 4");
  process.env.AGENTSTACK_ENABLE_TEST_HOOKS = '1';
  const liveRejected = await propose(toolCalls, 'session-engineer', {
    toolName: 'mock_ticket_update',
    arguments: { ticketId: 'DEMO-101', status: 'done' },
    faultInjection: 'outcome_unknown',
  });
  assert.equal(liveRejected.status, 400, 'live-slot sessions must reject faultInjection even with gate');
  assert.deepEqual(await counts(), before, 'live-slot rejected faultInjection must leave zero ledger side effects');
  await query("UPDATE agent_slots SET mode = 'mock' WHERE slot_number = 4");
  delete process.env.AGENTSTACK_ENABLE_TEST_HOOKS;

  // 5d) ゲート有効起動では audit_events に test_hooks_enabled がちょうど 1 行（ログ監査）。
  const auditBefore = (await one("SELECT COUNT(*)::int AS n FROM audit_events WHERE action = 'test_hooks_enabled'")).n;
  const gated = spawn(process.execPath, ['--import', 'tsx', 'worker/index.ts'], {
    env: {
      ...process.env,
      AGENTSTACK_ENABLE_TEST_HOOKS: '1',
      NODE_ENV: 'test',
      AGENTSTACK_KILL_SWITCH: '1',
      WORKER_HEALTH_PORT: '3982',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let auditDelta = 0;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && auditDelta === 0) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    auditDelta = (await one("SELECT COUNT(*)::int AS n FROM audit_events WHERE action = 'test_hooks_enabled'")).n - auditBefore;
  }
  gated.kill('SIGTERM');
  await new Promise((resolve) => gated.on('exit', resolve));
  assert.equal(auditDelta, 1, 'gated startup must write exactly one test_hooks_enabled audit row');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
