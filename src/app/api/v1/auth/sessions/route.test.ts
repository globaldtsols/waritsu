// Issue #85: セッション一覧ルートの認可テスト（DB 非接続）。
// approver 以外（operator）の 403 と未認証の 401 を、DB アクセス
// （ensureDatabase）より前の段階で検証する。DB を触らないためレスポンスが
// 403/401 のまま返ることで「DB より先に認可判定が走る」ことも同時に示す。
// db.ts はモジュール先頭で DATABASE_URL を読むため、ダミー値を先に設定して
// から動的 import する（pg Pool は遅延接続なので実際に接続は発生しない）。
// 静的 import（vitest）はルートモジュールを読み込まないため、この順序で安全。
process.env.DATABASE_URL ??= 'postgres://localhost:5432/unit-test-unused';
// モック approver フォールバックを除外する（これが有効だと Cookie なしの
// リクエストでも actor が解決され、401 の検証意味を失う）。
delete process.env.MOCK_AUTH_ENABLED;
// sessionSecret() は 32 文字以上のシークレットを要求する。
process.env.AGENTSTACK_SESSION_SECRET ??= 'sessions-route-test-session-secret-0123456789';

import { describe, expect, it } from 'vitest';

const { GET } = await import('./route');
const { SESSION_COOKIE_NAME, signSession } = await import('@/server/auth');

function cookieRequest(cookie: string | undefined): Request {
  const headers = new Headers();
  if (cookie !== undefined) headers.set('cookie', cookie);
  return new Request('http://localhost/api/v1/auth/sessions', { method: 'GET', headers });
}

const operatorCookie = `${SESSION_COOKIE_NAME}=${signSession({ id: 'operator-1', role: 'operator' })}`;

describe('GET /api/v1/auth/sessions authorization', () => {
  it('rejects a non-approver (operator) with 403', async () => {
    const response = await GET(cookieRequest(operatorCookie));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Approver role required' });
  });

  it('rejects an unauthenticated request with 401', async () => {
    const response = await GET(cookieRequest(undefined));
    expect(response.status).toBe(401);
  });

  it('rejects a tampered session token with 401', async () => {
    const response = await GET(cookieRequest(`${SESSION_COOKIE_NAME}=as1.tampered.signature`));
    expect(response.status).toBe(401);
  });
});
