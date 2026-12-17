// Issue #118（繰り越し・QA 指摘）: 予算管理ルート（Issue #69）の認可テスト。
// Issue #116 の TTL ルートと同じ方針で、approver 以外（operator）の 403 と
// 未認証の 401 を DB アクセス（ensureDatabase）より前の段階で検証する。
// DB を触らないためレスポンスが 403/401 のまま返ることで「DB より先に認可判定が
// 走る」ことも同時に示す。db.ts はモジュール先頭で DATABASE_URL を読むため、
// ダミー値を先に設定してから動的 import する（pg Pool は遅延接続なので実際に
// 接続は発生しない）。静的 import（vitest）はルートモジュールを読み込まないため、
// この順序で安全。
process.env.DATABASE_URL ??= 'postgres://localhost:5432/unit-test-unused';
// モック approver フォールバックを除外する（これが有効だと Cookie なしの
// リクエストでも actor が解決され、401 の検証意味を失う）。
delete process.env.MOCK_AUTH_ENABLED;
// sessionSecret() は 32 文字以上のシークレットを要求する。
process.env.AGENTSTACK_SESSION_SECRET ??= 'budget-route-test-session-secret-0123456789abcdef';

import { describe, expect, it } from 'vitest';

const { DELETE, GET, PUT } = await import('./route');
const { SESSION_COOKIE_NAME, signSession } = await import('@/server/auth');

function cookieRequest(method: string, cookie: string | undefined, body?: unknown): Request {
  const headers = new Headers();
  if (cookie !== undefined) headers.set('cookie', cookie);
  if (body !== undefined) headers.set('content-type', 'application/json');
  return new Request('http://localhost/api/v1/admin/settings/budget', {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const operatorCookie = `${SESSION_COOKIE_NAME}=${signSession({ id: 'operator-1', role: 'operator' })}`;

describe('GET /api/v1/admin/settings/budget authorization', () => {
  it('rejects a non-approver (operator) with 403', async () => {
    const response = await GET(cookieRequest('GET', operatorCookie));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Approver role required' });
  });

  it('rejects an unauthenticated request with 401', async () => {
    const response = await GET(cookieRequest('GET', undefined));
    expect(response.status).toBe(401);
  });

  it('rejects a tampered session token with 401', async () => {
    const response = await GET(cookieRequest('GET', `${SESSION_COOKIE_NAME}=as1.tampered.signature`));
    expect(response.status).toBe(401);
  });
});

describe('PUT /api/v1/admin/settings/budget authorization', () => {
  it('rejects a non-approver (operator) with 403', async () => {
    const response = await PUT(cookieRequest('PUT', operatorCookie, { cloudMonthlyLimitJpy: 250_000 }));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Approver role required' });
  });

  // 認可は本文検証より先: operator の不正な本文は 422 ではなく 403 になる。
  it('checks authorization before validating the body (invalid body still 403)', async () => {
    const response = await PUT(cookieRequest('PUT', operatorCookie, { cloudMonthlyLimitJpy: 'not-a-number' }));
    expect(response.status).toBe(403);
  });

  it('rejects an unauthenticated request with 401 even without a body', async () => {
    const response = await PUT(cookieRequest('PUT', undefined));
    expect(response.status).toBe(401);
  });
});

describe('DELETE /api/v1/admin/settings/budget authorization', () => {
  it('rejects a non-approver (operator) with 403', async () => {
    const response = await DELETE(cookieRequest('DELETE', operatorCookie));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Approver role required' });
  });

  it('rejects an unauthenticated request with 401', async () => {
    const response = await DELETE(cookieRequest('DELETE', undefined));
    expect(response.status).toBe(401);
  });
});