import assert from 'node:assert/strict';
import { Client } from 'pg';

// Issue #159(d): ログイン失敗制限の共有ストア契約試験。
// 失敗回数が DB（login_throttle）で数えられ、別コネクション（＝別 replica /
// 再起動後プロセス）から参照・共有できること、ブロック・解除・ウィンドウ
// 経過後のリセットが意図した意味論どおり動作することを検証する。
// 単位の意味論テストは src/server/login-throttle.test.ts を参照。
async function main() {
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required');
  const databaseName = `agentstack_throttle_${process.pid}`;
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
    await run(query, testUrl.toString());
    console.log('Login throttle checks passed: shared DB store counts failures across connections (replica-safe), blocks after 5 within a 15-minute window, block expiry and per-key clear release attempts, window expiry resets the counter, trusted client IP header is respected only when configured (Issue #159(d)).');
  } finally {
    await pool.end();
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await cleanup.end();
  }
}

type Query = (text: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[] }>;

async function run(query: Query, testUrl: string) {
  const { clearLoginThrottle, loginAttemptAllowed, recordLoginFailure, trustedClientIp } = await import(
    '../src/server/login-throttle'
  );
  const key = '203.0.113.7|admin';

  // 0) 信頼済みヘッダ未設定時は X-Forwarded-For を信用しない（偽装対策）。
  delete process.env.AGENTSTACK_TRUSTED_CLIENT_IP_HEADER;
  const spoofed = new Request('http://localhost/api/v1/auth/login', { headers: { 'x-forwarded-for': '1.1.1.1' } });
  assert.equal(trustedClientIp(spoofed), 'direct');
  process.env.AGENTSTACK_TRUSTED_CLIENT_IP_HEADER = 'X-Forwarded-For';
  const gatewayRequest = new Request('http://localhost/api/v1/auth/login', {
    headers: { 'x-forwarded-for': '1.1.1.1, 203.0.113.7' },
  });
  assert.equal(trustedClientIp(gatewayRequest), '203.0.113.7', 'rightmost gateway-appended value wins');
  delete process.env.AGENTSTACK_TRUSTED_CLIENT_IP_HEADER;

  // 1) 初期状態: 試行は許可、行は存在しない。
  assert.equal((await loginAttemptAllowed(key)).allowed, true);
  assert.equal((await query('SELECT * FROM login_throttle WHERE throttle_key = $1', [key])).rows.length, 0);

  // 2) 5 回の失敗でブロック。DB 行が failures=5 とブロック時刻を持つ。
  for (let attempt = 0; attempt < 5; attempt += 1) await recordLoginFailure(key);
  const blocked = await loginAttemptAllowed(key);
  assert.equal(blocked.allowed, false, 'blocked after 5 failures');
  assert.ok(blocked.retryAfterMs > 0);
  const row = (await query('SELECT failures, blocked_until FROM login_throttle WHERE throttle_key = $1', [key])).rows[0];
  assert.equal(row.failures, 5);
  assert.ok(row.blocked_until instanceof Date, 'blocked_until set');

  // 3) 別コネクション（別 replica 相当）からも同じ状態が見える＝共有ストア。
  const replica = new Client({ connectionString: testUrl });
  await replica.connect();
  const replicaRow = (await replica.query('SELECT failures, blocked_until FROM login_throttle WHERE throttle_key = $1', [key])).rows[0];
  await replica.end();
  assert.equal(replicaRow.failures, 5, 'failure count visible from another connection');
  assert.ok(replicaRow.blocked_until instanceof Date, 'block visible from another connection');

  // 4) ブロック時刻を過去にすると再試行可能になり、行は片付く。
  await query("UPDATE login_throttle SET blocked_until = clock_timestamp() - interval '1 minute' WHERE throttle_key = $1", [key]);
  assert.equal((await loginAttemptAllowed(key)).allowed, true, 'expired block releases attempts');
  assert.equal((await query('SELECT * FROM login_throttle WHERE throttle_key = $1', [key])).rows.length, 0, 'stale row removed');

  // 5) 成功時のクリアは键単位。
  await recordLoginFailure(key);
  await recordLoginFailure('203.0.113.8|admin');
  await clearLoginThrottle(key);
  assert.equal((await query('SELECT * FROM login_throttle WHERE throttle_key = $1', [key])).rows.length, 0);
  assert.equal((await query('SELECT * FROM login_throttle WHERE throttle_key = $1', ['203.0.113.8|admin'])).rows.length, 1, 'other key untouched');
  await clearLoginThrottle();

  // 6) 計測ウィンドウ経過後はカウンターがリセットされる。
  await recordLoginFailure(key);
  await recordLoginFailure(key);
  await query("UPDATE login_throttle SET window_start = clock_timestamp() - interval '16 minutes' WHERE throttle_key = $1", [key]);
  assert.equal((await loginAttemptAllowed(key)).allowed, true, 'expired window releases attempts');
  assert.equal((await query('SELECT * FROM login_throttle WHERE throttle_key = $1', [key])).rows.length, 0, 'expired window row removed');
  await recordLoginFailure(key);
  const fresh = (await query('SELECT failures FROM login_throttle WHERE throttle_key = $1', [key])).rows[0];
  assert.equal(fresh.failures, 1, 'counter restarts after window expiry');
  await clearLoginThrottle();
  assert.equal((await query('SELECT * FROM login_throttle')).rows.length, 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});