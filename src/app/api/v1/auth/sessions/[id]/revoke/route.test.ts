// Issue #85: セッション個別失効ルートの認可テスト（DB 非接続）。
// approver 以外（operator）の 403 と未認証の 401 を、DB アクセス
// （ensureDatabase）より前の段階で検証する。DB を触らないためレスポンスが
// 403/401 のまま返ることで「DB より先に認可判定が走る」ことも同時に示す。
// db.ts はモジュール先頭で DATABASE_URL を読むため、ダミー値を先に設定して
// から動的 import する（pg Pool は遅延接続なので実際に接続は発生しない）。
process.env.DATABASE_URL ??= 'postgres://localhost:5432/unit-test-unused';
delete process.env.MOCK_AUTH_ENABLED;
process.env.AGENTSTACK_SESSION_SECRET ??= 'revoke-route-test-session-secret-0123456789ab';

import { describe, expect, it } from 'vitest';

const { POST } = await import('./route');
const { SESSION_COOKIE_NAME, signSession } = await import('@/server/auth');

function revokeRequest(method: string, cookie: string | undefined): Request {
  const headers = new Headers();
  if (cookie !== undefined) headers.set('cookie', cookie);
  return new Request('http://localhost/api/v1/auth/sessions/target-sid/revoke', { method, headers });
}

function routeContext(): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id: 'target-sid' }) };
}

const operatorCookie = `${SESSION_COOKIE_NAME}=${signSession({ id: 'operator-1', role: 'operator' })}`;

describe('POST /api/v1/auth/sessions/[id]/revoke authorization', () => {
  it('rejects a non-approver (operator) with 403', async () => {
    const response = await POST(revokeRequest('POST', operatorCookie), routeContext());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Approver role required' });
  });

  it('rejects an unauthenticated request with 401', async () => {
    const response = await POST(revokeRequest('POST', undefined), routeContext());
    expect(response.status).toBe(401);
  });

  it('rejects a tampered session token with 401', async () => {
    const response = await POST(revokeRequest('POST', `${SESSION_COOKIE_NAME}=as1.tampered.signature`), routeContext());
    expect(response.status).toBe(401);
  });
});
