// Issue #85: セッション失効の統合チェック（DB あり・CI 専用）。
// 緊急ログイン前提の環境変数を設定し、テスト専用 DB で
// レジストリ登録 → 一覧 → 個別失効 → 全失効 → 監査記録 → ログイン MFA 結合
// （有効 TOTP → 200・誤コード → 401）までを検証する。
// workflow-check.ts と同じ流儀: 固有 DB を作って使い、最後に削除する。
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

// チェックスクリプト専用資格情報（CI 専用・使い捨て DB でのみ使用）。
// ログイン MFA 結合テストではユーザー名・パスワード・シークレットが判明している必要があるため、
// randomUUID の代わりに確定値を使う（本物の secret ではない）。
const CHECK_USERNAME = 'admin-check';
const CHECK_PASSWORD = 'session-revocation-check-password';

async function main() {
  // モックフォールバック無効: Cookie 経路のみで認可を検証する。
  delete process.env.MOCK_AUTH_ENABLED;
  process.env.AGENTSTACK_EMERGENCY_LOGIN_ENABLED = 'true';
  process.env.AGENTSTACK_SESSION_SECRET ??= 'session-revocation-check-secret-0123456789';
  const { hashAdminPassword } = await import('../src/server/auth');
  const { generateTotpSecret } = await import('../src/server/totp');
  process.env.AGENTSTACK_ADMIN_USERNAME = CHECK_USERNAME;
  process.env.AGENTSTACK_ADMIN_PASSWORD_HASH = hashAdminPassword(CHECK_PASSWORD);
  process.env.AGENTSTACK_ADMIN_TOTP_SECRET ??= generateTotpSecret();

  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required');
  const databaseName = `agentstack_sessions_${process.pid}`;
  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = '/postgres';
  const testUrl = new URL(sourceUrl);
  testUrl.pathname = `/${databaseName}`;
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  await admin.end();
  // db.ts は import 時に DATABASE_URL を読むため、書き換えてから動的 import する。
  process.env.DATABASE_URL = testUrl.toString();

  const { ensureDatabase, pool } = await import('../src/server/db');
  try {
    await ensureDatabase();
    await run(pool);
    console.log('Session revocation checks passed: registry registration, active-session listing with current flag, single revocation (200/409/404), revoke-all excluding the current session, revocation audit events, and login MFA combination (Issue #85).');
  } finally {
    await pool.end();
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await cleanup.end();
  }
}

async function run(pool: import('pg').Pool) {
  const { issueSession, SESSION_COOKIE_NAME } = await import('../src/server/auth');
  const { registerSession, isSessionActive } = await import('../src/server/session-registry');
  const listRoute = (await import('../src/app/api/v1/auth/sessions/route')).GET;
  const revokeRoute = (await import('../src/app/api/v1/auth/sessions/[id]/revoke/route')).POST;
  const revokeAllRoute = (await import('../src/app/api/v1/auth/sessions/revoke-all/route')).POST;

  const currentActor = { id: 'approver-check', role: 'approver' as const };
  const current = issueSession(currentActor); // 呼び出し側自身のセッション
  const other = issueSession({ id: 'approver-other', role: 'approver' });
  const legacy = issueSession({ id: 'operator-legacy', role: 'operator' });

  await registerSession({ sid: current.sid, userId: currentActor.id, role: 'approver', authMethod: 'emergency_password', userAgent: 'check', expiresAt: current.expiresAt });
  await registerSession({ sid: other.sid, userId: 'approver-other', role: 'approver', authMethod: 'oidc', userAgent: 'check', expiresAt: other.expiresAt });
  await registerSession({ sid: legacy.sid, userId: 'operator-legacy', role: 'operator', authMethod: 'emergency_password', expiresAt: legacy.expiresAt });

  assert.equal(await isSessionActive(current.sid), true, 'newly registered session is active');

  const cookie = `${SESSION_COOKIE_NAME}=${current.token}`;

  // 一覧: 3 件、current は呼び出し側のセッション
  const listResponse = await listRoute(new Request('http://localhost/api/v1/auth/sessions', { headers: { cookie } }));
  assert.equal(listResponse.status, 200);
  const listBody = await listResponse.json();
  assert.equal(listBody.sessions.length, 3);
  const markedCurrent = listBody.sessions.filter((session: { current: boolean }) => session.current);
  assert.equal(markedCurrent.length, 1);
  assert.equal(markedCurrent[0].id, current.sid);

  // 個別失効: legacy（operator）セッションを失効 → 200、以後 inactive
  const revokeResponse = await revokeRoute(
    revocationRequest(cookie, legacy.sid),
    { params: Promise.resolve({ id: legacy.sid }) },
  );
  assert.equal(revokeResponse.status, 200, 'single revocation succeeds');
  assert.equal(await isSessionActive(legacy.sid), false, 'revoked session is inactive');

  // 失効済みは 409、不在は 404
  const replayResponse = await revokeRoute(
    revocationRequest(cookie, legacy.sid),
    { params: Promise.resolve({ id: legacy.sid }) },
  );
  assert.equal(replayResponse.status, 409, 'already-revoked returns 409');
  const missingSid = randomUUID();
  const missingResponse = await revokeRoute(
    revocationRequest(cookie, missingSid),
    { params: Promise.resolve({ id: missingSid }) },
  );
  assert.equal(missingResponse.status, 404, 'unknown session returns 404');

  // 全失効: current（呼び出し側）を除き、残り（other）のみ失効
  const revokeAllResponse = await revokeAllRoute(new Request('http://localhost/api/v1/auth/sessions/revoke-all', {
    method: 'POST',
    headers: { cookie },
  }));
  assert.equal(revokeAllResponse.status, 200);
  const revokeAllBody = await revokeAllResponse.json();
  assert.equal(revokeAllBody.revoked, 1, 'revoke-all revokes exactly the other session');
  assert.equal(await isSessionActive(other.sid), false, 'revoke-all revoked the other session');
  assert.equal(await isSessionActive(current.sid), true, 'revoke-all keeps the current session');

  // 監査: 個別失効と全失効のイベントが残る
  const audits = await pool.query(
    `SELECT action FROM audit_events WHERE action IN ('auth.session_revoked', 'auth.sessions_revoked_all')`,
  );
  assert.ok(audits.rows.some((row) => row.action === 'auth.session_revoked'), 'single revocation audited');
  assert.ok(audits.rows.some((row) => row.action === 'auth.sessions_revoked_all'), 'revoke-all audited');

  // ログイン MFA 結合: 有効な TOTP コード → 200 + Set-Cookie + レジストリ登録、誤コード → 401。
  const { totpCode } = await import('../src/server/totp');
  const loginRoute = (await import('../src/app/api/v1/auth/login/route')).POST;
  const secret = process.env.AGENTSTACK_ADMIN_TOTP_SECRET as string;
  const loginRequest = (code: string) =>
    new Request('http://localhost/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: CHECK_USERNAME, password: CHECK_PASSWORD, totpCode: code }),
    });
  const validLogin = await loginRoute(loginRequest(totpCode(secret)));
  assert.equal(validLogin.status, 200, 'valid password + TOTP logs in');
  assert.ok(validLogin.headers.get('set-cookie'), 'successful login sets the session cookie');
  const loginRows = await pool.query(
    `SELECT 1 FROM auth_sessions WHERE user_id = $1 AND revoked_at IS NULL`,
    [`admin:${CHECK_USERNAME}`],
  );
  assert.equal(loginRows.rowCount, 1, 'successful login registers exactly one session');
  // 誤コード: 許容窓（±1 ステップ）外＝5 ステップ（150 秒）前のコード。
  const staleCode = totpCode(secret, Date.now() - 5 * 30_000);
  const invalidLogin = await loginRoute(loginRequest(staleCode));
  assert.equal(invalidLogin.status, 401, 'wrong TOTP code is rejected');
}

function revocationRequest(cookie: string, sid: string): Request {
  return new Request(`http://localhost/api/v1/auth/sessions/${sid}/revoke`, {
    method: 'POST',
    headers: { cookie },
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
