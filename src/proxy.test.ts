// Issue #85: proxy（旧 middleware）の失効強制テスト。
// レジストリ（session-registry）をモックし、失効・未登録・DB 障害時の
// 401/503 と Cookie 消去の挙動を検証する（Next 実行環境なしの node テスト）。
process.env.AGENTSTACK_SESSION_SECRET ??= 'proxy-test-secret-0123456789abcdef';

import { createHmac } from 'node:crypto';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const registryMock = vi.hoisted(() => ({ isSessionActive: vi.fn() }));
vi.mock('@/server/session-registry', () => ({ isSessionActive: registryMock.isSessionActive }));

import { proxy } from '@/proxy';
import { issueSession, SESSION_COOKIE_NAME } from '@/server/auth';

// NextResponse.next() のパススルー印（x-middleware-next: 1）。
const PASSES_THROUGH = '1';

function makeRequest(pathname: string, token?: string): NextRequest {
  const headers = new Headers();
  if (token !== undefined) headers.set('cookie', `${SESSION_COOKIE_NAME}=${token}`);
  return new NextRequest(`http://localhost${pathname}`, { headers });
}

// sid を持たない legacy トークン（#85 以前に発行されたもの）を再構築する。
function legacyToken(): string {
  const secret = process.env.AGENTSTACK_SESSION_SECRET as string;
  const payload = Buffer.from(JSON.stringify({ uid: 'legacy-user', role: 'approver', exp: Date.now() + 60_000 })).toString('base64url');
  const signature = createHmac('sha256', secret).update(payload).digest('base64url');
  return `as1.${payload}.${signature}`;
}

function cookieOf(response: Response): string | null {
  return response.headers.get('set-cookie');
}

beforeEach(() => {
  registryMock.isSessionActive.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('proxy pass-through', () => {
  it('lets requests without a session cookie through without a registry check', async () => {
    const response = await proxy(makeRequest('/api/v1/dashboard'));
    expect(response.headers.get('x-middleware-next')).toBe(PASSES_THROUGH);
    expect(registryMock.isSessionActive).not.toHaveBeenCalled();
  });

  it('lets tampered tokens through to downstream 401 handling without a registry check', async () => {
    const response = await proxy(makeRequest('/api/v1/dashboard', 'as1.tampered.payload'));
    expect(response.headers.get('x-middleware-next')).toBe(PASSES_THROUGH);
    expect(registryMock.isSessionActive).not.toHaveBeenCalled();
  });

  it('lets an active registered session through without clearing the cookie', async () => {
    registryMock.isSessionActive.mockResolvedValue(true);
    const response = await proxy(makeRequest('/api/v1/dashboard', issueSession({ id: 'u1', role: 'approver' }).token));
    expect(response.headers.get('x-middleware-next')).toBe(PASSES_THROUGH);
    expect(cookieOf(response)).toBeNull();
  });
});

describe('proxy revocation enforcement on API paths', () => {
  it('rejects a revoked session with 401 and clears the cookie', async () => {
    registryMock.isSessionActive.mockResolvedValue(false);
    const response = await proxy(makeRequest('/api/v1/dashboard', issueSession({ id: 'u1', role: 'approver' }).token));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Session is no longer valid. Sign in again.' });
    expect(cookieOf(response)).toContain('Max-Age=0');
  });

  it('rejects a legacy token without sid with 401 without a registry check', async () => {
    const response = await proxy(makeRequest('/api/v1/dashboard', legacyToken()));
    expect(response.status).toBe(401);
    expect(cookieOf(response)).toContain('Max-Age=0');
    expect(registryMock.isSessionActive).not.toHaveBeenCalled();
  });

  it('returns 503 and keeps the cookie when the registry is unreachable', async () => {
    registryMock.isSessionActive.mockRejectedValue(new Error('db down'));
    const response = await proxy(makeRequest('/api/v1/dashboard', issueSession({ id: 'u1', role: 'approver' }).token));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Session verification is temporarily unavailable' });
    // 一時的障害では Cookie を消さない（復旧後に同一セッションを再利用できる）。
    expect(cookieOf(response)).toBeNull();
    expect(console.error).toHaveBeenCalledWith('[proxy] session registry check failed', expect.objectContaining({ message: 'db down' }));
  });
});

describe('proxy revocation enforcement on the page path', () => {
  it('re-renders the page for a revoked session and clears the cookie', async () => {
    registryMock.isSessionActive.mockResolvedValue(false);
    const response = await proxy(makeRequest('/', issueSession({ id: 'u1', role: 'approver' }).token));
    expect(response.headers.get('x-middleware-next')).toBe(PASSES_THROUGH);
    expect(cookieOf(response)).toContain('Max-Age=0');
  });

  it('re-renders the page without clearing the cookie when the registry is unreachable', async () => {
    registryMock.isSessionActive.mockRejectedValue(new Error('db down'));
    const response = await proxy(makeRequest('/', issueSession({ id: 'u1', role: 'approver' }).token));
    // forwarded request からの Cookie 除去（fail-closed）は行われるが、
    // レスポンスでの Cookie 消去は行わない（一時的障害のため）。
    expect(response.headers.get('x-middleware-next')).toBe(PASSES_THROUGH);
    expect(cookieOf(response)).toBeNull();
  });
});
