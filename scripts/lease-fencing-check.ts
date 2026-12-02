// Issue #36 Tier0（実行 lease / epoch fencing）はしご訓練。
// 偽 OpenAI 互換サーバー（scripts/fake-openai-server.ts）と専用 DB で、設計
// docs/ph9-execution-lease-fencing-design.md の Tier0 不変条件を検証する:
//   FI-T01   : claim txn 中の advisory xact lock 直列化（lock_timeout で有界）と kill 後の再開、他 session の progress
//   FI-C01   : 候補選定・reclaim の時刻判定は DB 時計だけ（INV-5。JS 時計罠の crafted 行）
//   FI-C01b  : 候補選定と reclaim UPDATE の間に takeover → reclaim UPDATE 0 行・Provider 二重叩き 0
//   FI-E01   : lease 過期後の commit fence 拒否 → ROLLBACK（台帳増分 0・runtime_commit_rejected 1 件）
//   FI-E01b  : Provider 失敗経路（failTurn）も同じフェンス → failed 確定・interaction 作成ともにしない
//   FI-E02a  : reclaim cap（turn 2 / session 4）到達で候補からも reclaim SQL も 0 行（INV-6）。
//              abandoned の terminal 計上は候補クエリと enforceTurnLimit の別 assert（-3）
//   FI-E03   : lease 過期で自動復帰不可の turn を runtime_lease_expired_awaiting_human で
//              可視化（dedup・mode/effect 適否。EE major-1）
//   CHECK    : §4.1 の strata_turns CHECK 境界（lease_seconds/lease_cols/deadline/epoch/effect_class）
// FI-G01 の test hooks ゲート起動拒否は test:kill、FI-L09 は test:workflow、FI-L10 は test:runtime:strata が担う。
// ⚠️ 偽バックエンドでの訓練であり、G3 実証の証拠ではない。
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(label: string, predicate: () => Promise<boolean>, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await sleep(50);
  }
  throw new Error(`timeout waiting for ${label}`);
}

type Fake = Awaited<ReturnType<typeof import('./fake-openai-server').startFakeStrataServer>>;
type Query = (text: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[]; rowCount: number | null }>;

async function main() {
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required');
  const databaseName = `agentstack_lease_${process.pid}`;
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
  process.env.AGENTSTACK_ENABLE_TEST_HOOKS = '1';
  process.env.AGENTSTACK_STRATA_AUTO_RECLAIM = 'read';
  // 縮小 drill 次元（§8 の drill relaxation を使う）: P=1000 < C=6000、4H=L*1000、tick=C+30000。
  process.env.AGENTSTACK_STRATA_HEARTBEAT_MS = '500';
  process.env.AGENTSTACK_STRATA_LEASE_SECONDS = '2';
  process.env.AGENTSTACK_STRATA_TIMEOUT_MS = '1000';
  process.env.AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS = '6000';
  process.env.AGENTSTACK_STRATA_TICK_DEADLINE_MS = '36000';
  process.env.AGENTSTACK_STRATA_MAX_TURNS = '1';
  process.env.AGENTSTACK_KILL_SWITCH = '';

  const { startFakeStrataServer } = await import('./fake-openai-server');
  const fake = await startFakeStrataServer();
  process.env.AGENTSTACK_STRATA_BASE_URL = fake.baseUrl;
  process.env.AGENTSTACK_STRATA_API_KEY = 'fake-drill-key';
  process.env.AGENTSTACK_STRATA_MODEL = 'strata-test';
  process.env.AGENTSTACK_SESSION_SECRET = 'drill-only-session-secret-0123456789-abcdefghijklmn';

  const db = await import('../src/server/db') as any;
  try {
    await db.ensureDatabase();
    await run(db.query as Query, fake);
    console.log('Lease fencing checks passed (FI-T01, FI-C01/C01a/C01b/C02/C03, FI-E01/E01b, FI-E02a, FI-E03, CHECK境界): claim 直列化と有界 lock、DB 時計だけ、commit・failTurn 双方の fence、commit・failTurn DB エラーの台帳痕跡（増分未確認）、reclaim cap、abandoned terminal、lease 過期人間待ち announce を確認。');
  } finally {
    await fake.close().catch(() => undefined);
    await Promise.all([db.pool.end().catch(() => undefined), db.workerPool?.end().catch(() => undefined)]);
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await cleanup.end();
  }
}

async function run(query: Query, fake: Fake) {
  const { runtimeConfig, strataTick, enforceTurnLimit, announceLeaseExpiryAwaitingHuman,
    LEASE_CANDIDATE_SQL, LEASE_RECLAIM_SQL, RECLAIM_CAP_TURN, RECLAIM_CAP_SESSION } = await import('../worker/strata-runtime');
  const cfg = runtimeConfig();
  const one = async (text: string, values?: unknown[]) => (await query(text, values)).rows[0];
  const count = async (text: string, values?: unknown[]) => Number((await one(`SELECT COUNT(*)::int AS n FROM (${text}) q`, values)).n);
  const providerCount = () => Number(fake.stats().chatRequests);
  const children: ChildProcess[] = [];

  // --- setup: seed のデモ占用を解放し、枠 1・4 を live、枠 2・3 を mock 除外（manual）に切替 ---
  await query('UPDATE slot_reservations SET released_at = NOW() WHERE slot_number BETWEEN 1 AND 4 AND released_at IS NULL');
  await query(`UPDATE sessions SET state = 'completed', released_at = NOW(), termination_evidence = 'drill_setup_release'
               WHERE slot_number BETWEEN 1 AND 4 AND released_at IS NULL`);
  await query(`UPDATE agent_slots SET role = 'engineer', provider = 'strata_onprem', mode = 'live' WHERE slot_number IN (1, 4)`);
  await query(`UPDATE agent_slots SET provider = 'genspark_manual', mode = 'manual' WHERE slot_number IN (2, 3)`);

  async function craftSession(slot: number, startedAgoSeconds = 0): Promise<string> {
    const id = randomUUID();
    await query(
      `INSERT INTO sessions (id, slot_number, state, started_at)
       VALUES ($1, $2, 'running', NOW() - make_interval(secs => $3))`,
      [id, slot, startedAgoSeconds],
    );
    return id;
  }
  const release = (id: string) => query('UPDATE sessions SET released_at = NOW() WHERE id = $1', [id]);

  // 正典 §5.1 候補クエリ（driver から import・写しによる退行見逃し防止）を ground truth として
  // LIMIT なしで全候補を返す。
  async function candidateRows(): Promise<Array<Record<string, any>>> {
    const result = await query(
      LEASE_CANDIDATE_SQL,
      [cfg.maxTurns, 'read', RECLAIM_CAP_TURN, RECLAIM_CAP_SESSION],
    );
    return result.rows;
  }

  // in_progress turn の crafted 行。既定は「DB 時計で過期した reclaim 可能な read turn」。
  async function craftTurn(sessionId: string, turn: number, over: Record<string, string> = {}) {
    const values: Record<string, string> = {
      id: `'${sessionId}:${turn}'`,
      session_id: `'${sessionId}'`,
      turn: String(turn),
      state: "'in_progress'",
      claim_token: `'drill-${turn}-${randomUUID().slice(0, 8)}'`,
      lease_epoch: '1',
      claimed_at: `NOW() - INTERVAL '10 seconds'`,
      lease_seconds: '2',
      heartbeat_at: `NOW() - INTERVAL '10 seconds'`,
      lease_until: `NOW() - INTERVAL '1 second'`,
      attempt_deadline: `NOW() + INTERVAL '3600 seconds'`,
      effect_class: "'read'",
      reclaim_count: '0',
      ...over,
    };
    const columns = Object.keys(values);
    await query(
      `INSERT INTO strata_turns (${columns.join(', ')}) VALUES (${columns.map((c) => values[c]).join(', ')})`,
    );
  }

  function spawnChild(extraEnv: Record<string, string>) {
    const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/lease-fencing-child.ts'], {
      env: { ...process.env, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.push(child);
    let out = '';
    let err = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      out += chunk.toString();
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      err += chunk.toString();
    });
    const exited = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
    return { child, exited, stdout: () => out, stderr: () => err };
  }

  // ============================================================ FI-C01 guard
  // DB 時計では lease は有効（lease_until 未来）だが claimed_at+lease_seconds（JS 時計判定の罠）では過期見える行。
  // 新実装は候補にせず Provider を呼ばない（INV-5: DB 時計だけ）。
  {
    const session = await craftSession(1, 3600);
    await craftTurn(session, 1, {
      claimed_at: `NOW() - INTERVAL '5000 seconds'`,
      lease_seconds: '120',
      heartbeat_at: `NOW() - INTERVAL '5000 seconds'`,
      lease_until: `NOW() + INTERVAL '3600 seconds'`,
    });
    const before = providerCount();
    assert.equal(await strataTick(cfg), false, 'FI-C01 guard: DB 時計で有効な lease は reclaim しない');
    assert.equal(providerCount(), before, 'FI-C01 guard: Provider 呼び出し 0');
    const row = await one('SELECT state, lease_epoch FROM strata_turns WHERE session_id = $1 AND turn = 1', [session]);
    assert.equal(row.state, 'in_progress');
    assert.equal(Number(row.lease_epoch), 1);
    await release(session);
  }

  // ============================================================ FI-C01a
  // DB 時計では過期（lease_until 過去）だが claimed_at が未来（JS 時計の罠: fresh に見える）の行。
  // 新実装は reclaim（epoch+1, reclaim_count+1, runtime_turn_reclaimed 1 件）して same-tick で完了させる。
  {
    const session = await craftSession(1, 7200);
    await craftTurn(session, 1, { claimed_at: `NOW() + INTERVAL '30 seconds'` });
    fake.reset([{ kind: 'text', content: 'drill C01a response' }]);
    const before = providerCount();
    assert.equal(await strataTick(cfg), true, 'FI-C01a: DB 時計過期の read turn は reclaim されて進行する');
    const row = await one('SELECT state, lease_epoch, reclaim_count FROM strata_turns WHERE session_id = $1 AND turn = 1', [session]);
    assert.equal(row.state, 'completed', 'FI-C01a: reclaim 後に same-tick commit');
    assert.equal(Number(row.lease_epoch), 2, 'FI-C01a: reclaim で epoch+1');
    assert.equal(Number(row.reclaim_count), 1, 'FI-C01a: reclaim で reclaim_count+1');
    assert.equal(providerCount(), before + 1, 'FI-C01a: Provider は 1 回だけ');
    assert.equal(await count('SELECT 1 FROM session_events WHERE session_id = $1 AND event_type = $2', [session, 'runtime_turn_reclaimed']), 1);
    await release(session);
  }

  // ============================================================ FI-C01b
  // 候補選定後・reclaim UPDATE 前に takeover が起きる（child が候補選定後ハング）。
  // 親が reclaim→完了 → child の reclaim UPDATE は 0 行（Provider 二重叩き 0）。
  {
    const session = await craftSession(1, 10_800);
    await craftTurn(session, 1);
    fake.reset([{ kind: 'text', content: 'drill C01b response' }]);
    const before = providerCount();
    const child = spawnChild({ LEASE_CHILD_SINGLE: '1', AGENTSTACK_STRATA_TEST_HANG_AFTER_CANDIDATE_MS: '3000' });
    await waitFor('FI-C01b: child after-candidate marker', async () => child.stdout().includes('lease-drill:after-candidate'), 20_000);
    assert.equal(await strataTick(cfg), true, 'FI-C01b: 親が reclaim して進行');
    const exitCode = await Promise.race([child.exited, sleep(10_000).then(() => undefined)]);
    assert.equal(exitCode, 0, `FI-C01b: child は失敗終了しない（stderr: ${child.stderr().slice(0, 400)}）`);
    assert.match(child.stdout(), /lease-child: tick=false/, 'FI-C01b: takeover された側の reclaim UPDATE は 0 行');
    const row = await one('SELECT state, lease_epoch, reclaim_count FROM strata_turns WHERE session_id = $1 AND turn = 1', [session]);
    assert.equal(row.state, 'completed');
    assert.equal(Number(row.lease_epoch), 2, 'FI-C01b: reclaim はちょうど 1 回（epoch 2）');
    assert.equal(Number(row.reclaim_count), 1);
    assert.equal(providerCount(), before + 1, 'FI-C01b: Provider 呼び出しは合計 1 回（二重叩き禁止）');
    assert.equal(await count('SELECT 1 FROM session_events WHERE session_id = $1 AND event_type = $2', [session, 'runtime_turn_reclaimed']), 1);
    await release(session);
  }

  // ============================================================ FI-C02（EE R5 major）
  // Provider を実際に叩いて課金された（usage 観測済み）応答の commit txn が DB エラー
  // （55P03 注入 = lock/statement timeout の模拟）で死んだとき、台帳増分は未確認（EE R6:
  // COMMIT ACK 喪失窓があるので「ゼロ」とは断定しない）のまま runtime_commit_db_error が
  // 観測 usage 付きでちょうど 1 行残ることを検証する。
  // 再 throw（握りつぶし禁止）と、lease 有効中の自動再実行なし（二重課金なし）も確認。
  {
    const session = await craftSession(1, 10_800);
    await craftTurn(session, 1);
    fake.reset([{ kind: 'text', content: 'drill C02 billed response', usage: { prompt_tokens: 321, completion_tokens: 65 } }]);
    const before = providerCount();
    process.env.AGENTSTACK_STRATA_TEST_FAIL_IN_COMMIT = '55P03';
    try {
      await assert.rejects(strataTick(cfg), (error: any) => error?.code === '55P03', 'FI-C02: commit txn の DB エラーは再 throw（握りつぶし禁止）');
    } finally {
      delete process.env.AGENTSTACK_STRATA_TEST_FAIL_IN_COMMIT;
    }
    assert.equal(providerCount(), before + 1, 'FI-C02: Provider は実行済み（課金発生）');
    const ev = await one(`SELECT summary FROM session_events WHERE session_id = $1 AND event_type = 'runtime_commit_db_error'`, [session]);
    assert.ok(ev, 'FI-C02: runtime_commit_db_error が 1 行残る');
    assert.match(ev.summary, /55P03/, 'FI-C02: error code が summary に残る');
    assert.match(ev.summary, /prompt=321\/completion=65/, 'FI-C02: 観測 usage（台帳未計上）が添えられる');
    assert.match(ev.summary, /台帳増分未確認/);
    assert.doesNotMatch(ev.summary, /DB 由来でない可能性/, 'FI-C02: SQLSTATE には非 DB 注記を付けない');
    assert.equal(await count('SELECT 1 FROM usage_records WHERE session_id = $1', [session]), 0, 'FI-C02: usage 台帳の増分ゼロ');
    const row = await one('SELECT state FROM strata_turns WHERE session_id = $1 AND turn = 1', [session]);
    assert.equal(row.state, 'in_progress', 'FI-C02: turn は in_progress のまま（状態に触れない）');
    assert.equal(await strataTick(cfg), false, 'FI-C02: lease 有効中は再実行しない（自動再試行なし）');
    assert.equal(providerCount(), before + 1, 'FI-C02: Provider を再呼び出ししない（二重課金なし）');
    assert.equal(
      await count('SELECT 1 FROM session_events WHERE session_id = $1 AND event_type = $2', [session, 'runtime_commit_db_error']),
      1, 'FI-C02: 痕跡イベントは 1 行のまま',
    );
    await release(session);
  }

  // ============================================================ FI-C03（EE R6 major）
  // 課金された（usage 観測済み）Provider 応答が unknown tool call で TurnFailure となり、
  // その failTurn txn までも DB エラー（55P03 注入）で死んだ窓。commit 分支と対の
  // runtime_fail_turn_db_error が観測 usage 付きでちょうど 1 行残り、turn は in_progress の
  // まま、自動再実行（二重課金）不发生であることを検証する。
  {
    const session = await craftSession(1, 10_800);
    await craftTurn(session, 1);
    fake.reset([{ kind: 'tool', calls: [{ name: 'no_such_tool', arguments: {} }], usage: { prompt_tokens: 432, completion_tokens: 76 } }]);
    const before = providerCount();
    process.env.AGENTSTACK_STRATA_TEST_FAIL_IN_FAILTURN = '55P03';
    try {
      await assert.rejects(strataTick(cfg), (error: any) => error?.code === '55P03', 'FI-C03: failTurn txn の DB エラーは再 throw（握りつぶし禁止）');
    } finally {
      delete process.env.AGENTSTACK_STRATA_TEST_FAIL_IN_FAILTURN;
    }
    assert.equal(providerCount(), before + 1, 'FI-C03: Provider は実行済み（課金発生）');
    const ev = await one(`SELECT summary FROM session_events WHERE session_id = $1 AND event_type = 'runtime_fail_turn_db_error'`, [session]);
    assert.ok(ev, 'FI-C03: runtime_fail_turn_db_error が 1 行残る');
    assert.match(ev.summary, /failTurn txn/);
    assert.match(ev.summary, /55P03/);
    assert.match(ev.summary, /prompt=432\/completion=76/, 'FI-C03: 観測 usage（台帳未計上）が添えられる');
    assert.match(ev.summary, /台帳増分未確認/);
    assert.equal(await count('SELECT 1 FROM usage_records WHERE session_id = $1', [session]), 0, 'FI-C03: usage は計上されない（failTurn 死ぬ）');
    assert.equal(await count('SELECT 1 FROM interaction_requests WHERE session_id = $1', [session]), 0, 'FI-C03: failTurn 死のため interaction_requests も作られない');
    const row = await one('SELECT state FROM strata_turns WHERE session_id = $1 AND turn = 1', [session]);
    assert.equal(row.state, 'in_progress', 'FI-C03: turn は in_progress のまま（failed に settle されない）');
    assert.equal(await strataTick(cfg), false, 'FI-C03: lease 有効中は再実行しない（自動再試行なし）');
    assert.equal(providerCount(), before + 1, 'FI-C03: Provider を再呼び出ししない（二重課金なし）');
    assert.equal(
      await count('SELECT 1 FROM session_events WHERE session_id = $1 AND event_type = $2', [session, 'runtime_fail_turn_db_error']),
      1, 'FI-C03: 痕跡イベントは 1 行のまま',
    );
    await release(session);
  }
  // child が claim txn（advisory xact lock）保持中にハング。親の tick は lock_timeout で
  // 有界に失敗し Provider を呼ばない。child を kill すると（ロールバック後）同じ turn を claim でき、
  // さらに別 session も進行する。
  {
    const session = await craftSession(1, 14_400);
    fake.reset([{ kind: 'text', content: 'drill T01 response' }]);
    const before = providerCount();
    const child = spawnChild({ AGENTSTACK_STRATA_TEST_HANG_IN_CLAIM_MS: '20000' });
    await waitFor('FI-T01: child が advisory lock を保持した idle-in-transaction', async () =>
      Number((await one(
        `SELECT COUNT(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND state = 'idle in transaction'
            AND query ILIKE '%pg_advisory_xact_lock%'`,
      )).n) >= 1, 20_000);
    const startedAt = Date.now();
    await assert.rejects(strataTick(cfg), (error: any) => error?.code === '55P03', 'FI-T01: lock_timeout で有界失敗');
    assert.ok(Date.now() - startedAt <= 12_000, 'FI-T01: 失敗は lock_timeout 付きで有界');
    assert.equal(providerCount(), before, 'FI-T01: lock 待ちの間 Provider は呼ばれない');
    assert.equal(await count('SELECT 1 FROM strata_turns WHERE session_id = $1', [session]), 0, 'FI-T01: ハング中は turn 未 commit');

    child.child.kill('SIGKILL');
    await child.exited;
    await waitFor('FI-T01: kill した child の backend 消滅', async () =>
      Number((await one(
        `SELECT COUNT(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND state = 'idle in transaction'`,
      )).n) === 0, 20_000);
    assert.equal(await count('SELECT 1 FROM strata_turns WHERE session_id = $1', [session]), 0, 'FI-T01: kill で claim txn はロールバック');
    assert.equal(await strataTick(cfg), true, 'FI-T01: kill 後は同じ turn を claim して進行');
    assert.equal((await one('SELECT state FROM strata_turns WHERE session_id = $1 AND turn = 1', [session])).state, 'completed');
    assert.equal(providerCount(), before + 1);

    // 別 session も次の tick で進行する（同一 slot で OK、先行 session は turn 上限で候補外）。
    const other = await craftSession(4, 0);
    fake.reset([{ kind: 'text', content: 'drill T01 other' }]);
    assert.equal(await strataTick(cfg), true, 'FI-T01: 他の live session が進む');
    assert.equal(await count('SELECT 1 FROM strata_turns WHERE session_id = $1 AND turn = 1', [other]), 1);
    await release(session);
    await release(other);
  }

  // ============================================================ FI-E01
  // claim 後・commit 前に lease を過期させる（crafted UPDATE）→ commit fence が拒否し
  // ROLLBACK。台帳増分ゼロ・turn は in_progress のまま・runtime_commit_rejected ちょうど 1 件。
  {
    const session = await craftSession(1, 18_000);
    fake.reset([{ kind: 'text', content: 'drill E01 response' }]);
    const before = providerCount();
    process.env.AGENTSTACK_STRATA_TEST_HANG_AFTER_CALL_MS = '2500';
    let tickResult: boolean;
    try {
      const tick = strataTick(cfg);
      await waitFor('FI-E01: turn row commit（claim）', async () =>
        (await count('SELECT 1 FROM strata_turns WHERE session_id = $1 AND turn = 1', [session])) === 1);
      await query('UPDATE strata_turns SET lease_until = clock_timestamp() - INTERVAL \'1 second\' WHERE session_id = $1 AND turn = 1', [session]);
      tickResult = await tick;
    } finally {
      delete process.env.AGENTSTACK_STRATA_TEST_HANG_AFTER_CALL_MS;
    }
    assert.equal(tickResult, false, 'FI-E01: fence 拒否の tick は false');
    const row = await one('SELECT state, lease_epoch FROM strata_turns WHERE session_id = $1 AND turn = 1', [session]);
    assert.equal(row.state, 'in_progress', 'FI-E01: fence 敗れは turn を書き換えない');
    assert.equal(Number(row.lease_epoch), 1);
    assert.equal(await count('SELECT 1 FROM usage_records WHERE session_id = $1', [session]), 0, 'FI-E01: usage 増分 0');
    assert.equal(await count('SELECT 1 FROM tool_calls WHERE session_id = $1', [session]), 0, 'FI-E01: tool 提案 0');
    assert.equal(await count('SELECT 1 FROM session_events WHERE session_id = $1 AND event_type = $2', [session, 'runtime_commit_rejected']), 1,
      'FI-E01: runtime_commit_rejected はちょうど 1 件');
    assert.equal(providerCount(), before + 1);
    await release(session);
  }

  // ============================================================ FI-E01b
  // Provider ハング（無応答 → client タイムアウト）の失敗経路。失敗は commit txn を
  // 通らないため、failTurn 側フェンスを検証できる唯一の組み方: claim 直後に偽サーバーへ
  // リクエストが到達した直後（〜ms）で lease を過期更新し、その後の Provider タイムアウト
  // （3000ms 後）で failTurn を発火させる。failTurn は failed 確定・usage・失敗発
  // interaction 作成をせず runtime_commit_rejected 1 行のみ。
  // ミューテーション検証済み: failTurn の assertCommitFence を外すとこの drill は赤になる。
  {
    const session = await craftSession(1, 19_000);
    fake.reset([{ kind: 'hang' }]);
    const before = providerCount();
    const tick = strataTick({ ...cfg, timeoutMs: 3_000 });
    await waitFor('FI-E01b: Provider リクエスト到達', async () => providerCount() === before + 1, 20_000);
    await query('UPDATE strata_turns SET lease_until = clock_timestamp() - INTERVAL \'1 second\' WHERE session_id = $1 AND turn = 1', [session]);
    assert.equal(await tick, false, 'FI-E01b: fence 拒否（failTurn 経路）の tick は false');
    const row = await one('SELECT state, lease_epoch FROM strata_turns WHERE session_id = $1 AND turn = 1', [session]);
    assert.equal(row.state, 'in_progress', 'FI-E01b: fence 敗れは失敗確定もしない');
    assert.equal(Number(row.lease_epoch), 1);
    assert.equal(await count('SELECT 1 FROM usage_records WHERE session_id = $1', [session]), 0, 'FI-E01b: usage 増分 0');
    assert.equal(await count('SELECT 1 FROM interaction_requests WHERE session_id = $1', [session]), 0, 'FI-E01b: 失敗発 interaction を作らない');
    assert.equal(await count('SELECT 1 FROM session_events WHERE session_id = $1 AND event_type = $2', [session, 'runtime_commit_rejected']), 1,
      'FI-E01b: runtime_commit_rejected はちょうど 1 件');
    assert.equal(providerCount(), before + 1);
    await release(session);
  }

  // ============================================================ FI-E02a（sub-1/-2/-3 含む）
  // AUTO_RECLAIM=read で reclaim を繰り返すと reclaim_count が turn cap 2 に達する:
  //   本体: 3 回目の tick は候補にならず、Provider 追加 0
  //   sub-2: 正典 §5.2 reclaim UPDATE を直接実行しても 0 行（epoch 不変）
  //   sub-1: 候補クエリからも外れ、同じ slot の別 session が進む
  //   sub-3: abandoned を候補クエリと enforceTurnLimit がそれぞれ単独で terminal 計上
  //   in_doubt: 候補クエリが session を除外
  {
    const session = await craftSession(1, 21_600);
    await craftTurn(session, 1);
    fake.reset([{ kind: 'text', content: 'e02 cycle 1' }, { kind: 'text', content: 'e02 cycle 2' }]);
    const before = providerCount();
    process.env.AGENTSTACK_STRATA_TEST_HANG_AFTER_CALL_MS = '2500';
    try {
      for (let cycle = 1; cycle <= 2; cycle += 1) {
        const tick = strataTick(cfg);
        await waitFor(`FI-E02a cycle ${cycle}: Provider 呼出`, async () => providerCount() === before + cycle);
        await query('UPDATE strata_turns SET lease_until = clock_timestamp() - INTERVAL \'1 second\' WHERE session_id = $1 AND turn = 1', [session]);
        assert.equal(await tick, false, `FI-E02a cycle ${cycle}: commit fence 拒否`);
      }
    } finally {
      delete process.env.AGENTSTACK_STRATA_TEST_HANG_AFTER_CALL_MS;
    }
    let row = await one('SELECT state, lease_epoch, reclaim_count FROM strata_turns WHERE session_id = $1 AND turn = 1', [session]);
    assert.equal(row.state, 'in_progress');
    assert.equal(Number(row.lease_epoch), 3, 'FI-E02a: reclaim 2 回で epoch 3');
    assert.equal(Number(row.reclaim_count), 2, 'FI-E02a: reclaim_count は turn cap 2');
    assert.equal(providerCount(), before + 2);

    // 3 回目: 候補クエリが除外 → tick false・Provider 0・epoch 不変。
    assert.equal(await strataTick(cfg), false, 'FI-E02a: cap 到達 session は候補にならない');
    assert.equal(providerCount(), before + 2, 'FI-E02a: cap 到達で Provider 追加なし');
    row = await one('SELECT lease_epoch FROM strata_turns WHERE session_id = $1 AND turn = 1', [session]);
    assert.equal(Number(row.lease_epoch), 3);

    // sub-2: reclaim UPDATE（正典 §5.2 を driver から import）を直接呼んでも 0 行（epoch 不変）。
    const direct = await query(
      LEASE_RECLAIM_SQL,
      [session, 1, 'direct-cap-probe', 2, 6, RECLAIM_CAP_TURN, RECLAIM_CAP_SESSION, 'drill-direct-probe'],
    );
    assert.equal(direct.rowCount, 0, 'FI-E02a-2: reclaim UPDATE 自身の cap で 0 行');
    assert.equal(Number((await one('SELECT lease_epoch FROM strata_turns WHERE session_id = $1 AND turn = 1', [session])).lease_epoch), 3);

    // sub-1: 候補クエリから除外され、同じ slot の別 session が次 tick で進む。
    const other = await craftSession(1, 0);
    const picked = await candidateRows();
    assert.ok(!picked.some((r) => r.session_id === session), 'FI-E02a-1: cap 到達 session は候補クエリからも除外');
    assert.ok(picked.some((r) => r.session_id === other), 'FI-E02a-1: 同じ slot の別 session は候補');
    fake.reset([{ kind: 'text', content: 'e02 other' }]);
    assert.equal(await strataTick(cfg), true, 'FI-E02a-1: 別 session が進む');
    assert.equal(await count('SELECT 1 FROM strata_turns WHERE session_id = $1 AND turn = 1', [other]), 1);
    await release(other);

    // sub-3a: abandoned 行のみの session は候補クエリから除外（terminal 計上）。
    const abandoned = await craftSession(4, 7_200);
    await craftTurn(abandoned, 1, { state: "'abandoned'", heartbeat_at: 'NULL', lease_until: 'NULL', attempt_deadline: 'NULL', effect_class: "'external_write'" });
    const picked2 = await candidateRows();
    assert.ok(!picked2.some((r) => r.session_id === abandoned), 'FI-E02a-3: 候補クエリが abandoned を terminal 計上');
    // sub-3b: enforceTurnLimit も abandoned を terminal として上限到達と判定（別 assert）。
    await enforceTurnLimit(cfg);
    assert.equal(
      await count(`SELECT 1 FROM interaction_requests WHERE session_id = $1 AND kind = 'question' AND title LIKE 'turn上限%' AND state IN ('open', 'responding')`, [abandoned]),
      1, 'FI-E02a-3: enforceTurnLimit が abandoned を terminal 計上',
    );

    // in_doubt が残る session は候補クエリから除外。
    const inDoubt = await craftSession(4, 7_800);
    await craftTurn(inDoubt, 1, { state: "'in_doubt'", heartbeat_at: 'NULL', lease_until: 'NULL', attempt_deadline: 'NULL', effect_class: "'external_write'" });
    const picked3 = await candidateRows();
    assert.ok(!picked3.some((r) => r.session_id === inDoubt), 'in_doubt の session は候補にしない');

    await release(session);
    await release(abandoned);
    await release(inDoubt);
  }

  // ============================================================ FI-E03: lease 過期人間待ち announce
  // AUTO_RECLAIM=off（既定）で lease 過期 turn が暗黙に滞留するのを、session_events で
  // 可視化する（EE major-1）。dedup・mode/effect 適否を検証する。
  {
    const announceCount = (id: string) =>
      count(`SELECT 1 FROM session_events WHERE session_id = $1 AND event_type = 'runtime_lease_expired_awaiting_human'`, [id]);

    // s1: 過期 external_write（どの mode でも自動復帰不可）→ 1 行、再実行で dedup。
    const s1 = await craftSession(1, 86_400);
    await craftTurn(s1, 1, { effect_class: "'external_write'" });
    const wroteFirst = await announceLeaseExpiryAwaitingHuman('read');
    assert.ok(wroteFirst >= 1, 'FI-E03: 過期 external_write を announce（この呼で 1 行以上）');
    assert.equal(await announceCount(s1), 1, 'FI-E03: s1 の event はちょうど 1 行');
    assert.equal(await announceLeaseExpiryAwaitingHuman('read'), 0, 'FI-E03: 再実行は dedup で 0 行');

    // s2: 過期 read で reclaim 可（reclaim_count 0）→ read mode では announce しない。
    const s2 = await craftSession(1, 87_000);
    await craftTurn(s2, 1);
    assert.equal(await announceLeaseExpiryAwaitingHuman('read'), 0, 'FI-E03: reclaim 可能な read は read mode で announce しない');
    assert.equal(await announceCount(s2), 0);
    // off mode なら read 過期も自動復帰不可 → announce される（summary に mode が入るため dedup は mode ごとに独立）。
    const wroteOff = await announceLeaseExpiryAwaitingHuman('off');
    assert.ok(wroteOff >= 1, 'FI-E03: off mode では read 過期も人間待ち');
    assert.equal(await announceCount(s2), 1, 'FI-E03: s2 は off で 1 行（read では 0 のまま）');

    // s3: cap 到達 read（reclaim_count = cap）→ 自動復帰不可 → read mode で 1 行（この呼の増分はちょうど 1）。
    const s3 = await craftSession(1, 87_600);
    await craftTurn(s3, 1, { reclaim_count: String(RECLAIM_CAP_TURN) });
    assert.equal(await announceLeaseExpiryAwaitingHuman('read'), 1, 'FI-E03: cap 到達 read は自動復帰不可 → ちょうど 1 行');
    assert.equal(await announceCount(s3), 1);

    // s4: release 済み session の孤児 turn は announce しない（人間待ちキューを
    // dead session のノイズで埋めない・EE R2 minor。enforceTurnLimit と同一基準）。
    const s4 = await craftSession(1, 88_200);
    await craftTurn(s4, 1, { effect_class: "'external_write'" });
    await release(s4);
    await announceLeaseExpiryAwaitingHuman('off');
    assert.equal(await announceCount(s4), 0, 'FI-E03: release 済み session の孤児は announce しない');

    // s5: 現 turn は turn cap 未満でも session 合計 reclaim が cap なら候補クエリ・reclaim UPDATE
    // の両方で弾かれ自動復帰不可 → read mode でも announce する（session cap を見ないと
    // 完全沈黙 stall・EE R3 major）。
    const s5 = await craftSession(4, 88_800);
    await craftTurn(s5, 1, { state: "'completed'", heartbeat_at: 'NULL', lease_until: 'NULL', attempt_deadline: 'NULL', reclaim_count: String(RECLAIM_CAP_TURN) });
    await craftTurn(s5, 2, { state: "'completed'", heartbeat_at: 'NULL', lease_until: 'NULL', attempt_deadline: 'NULL', reclaim_count: String(RECLAIM_CAP_TURN) });
    await craftTurn(s5, 3); // 過期 read・reclaim_count 0（session 合計はすでに cap）
    assert.equal(await announceLeaseExpiryAwaitingHuman('read'), 1, 'FI-E03: session cap 到達 read は自動復帰不可 → ちょうど 1 行');
    assert.equal(await announceCount(s5), 1);

    await release(s1);
    await release(s2);
    await release(s3);
    await release(s5);
  }

  // ============================================================ §4.1 CHECK 境界
  {
    const columns = await query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_name = 'strata_turns'
          AND column_name IN ('lease_epoch','heartbeat_at','lease_until','attempt_deadline','effect_class','reclaim_count')`,
    );
    assert.equal(columns.rows.length, 6, 'migration 011: Tier0 列が揃っている');
    const session = await craftSession(1, 0);
    let turn = 900;
    const rejects = async (label: string, extra: Record<string, string>) => {
      turn += 1;
      let message = '';
      try {
        await craftTurn(session, turn, extra);
      } catch (error: any) {
        message = String(error?.message ?? error);
      }
      // チェク名（*_check）を含む拒否であること（単なる column 欠落エラーでは通さない）。
      assert.ok(message.includes(label) && message.includes('_check'), `CHECK ${label} が拒否すること。got: ${message.slice(0, 200)}`);
    };
    await rejects('lease_seconds', { lease_seconds: '0' });
    await rejects('lease_seconds', { lease_seconds: '-1' });
    await rejects('lease_seconds', { lease_seconds: '3601' });
    await rejects('lease_cols', { heartbeat_at: 'NULL' });
    await rejects('lease_cols', { lease_until: 'NULL' });
    await rejects('lease_cols', { attempt_deadline: 'NULL' });
    await rejects('deadline', { lease_until: `NOW() + INTERVAL '10 seconds'`, attempt_deadline: `NOW() + INTERVAL '5 seconds'` });
    await rejects('lease_epoch', { lease_epoch: '0' });
    await rejects('effect_class', { effect_class: "'bogus'" });
    // 受理境界: lease_seconds 上限 3600、停止 state は timestamp NULL 可。
    await craftTurn(session, 950, { lease_seconds: '3600', lease_until: `NOW() + INTERVAL '3600 seconds'` });
    await craftTurn(session, 951, { state: "'abandoned'", heartbeat_at: 'NULL', lease_until: 'NULL', attempt_deadline: 'NULL' });
    await craftTurn(session, 952, { state: "'in_doubt'", heartbeat_at: 'NULL', lease_until: 'NULL', attempt_deadline: 'NULL' });
    await query('DELETE FROM strata_turns WHERE session_id = $1', [session]);
    await release(session);
  }

  assert.equal(Number(fake.stats().exhausted), 0, '偽 Provider の handler 枯渇（予定外の余分な呼び出し）が無いこと');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
