import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  actorFromSessionCookieValue,
  adminAccountConfigured,
  AuthenticationError,
  clearLoginThrottle,
  getLocalActor,
  hashAdminPassword,
  loginAttemptAllowed,
  recordLoginFailure,
  SESSION_COOKIE_NAME,
  sessionCookie,
  signSession,
  verifyAdminCredentials,
  verifySessionToken,
} from './auth';

const ENV_KEYS = [
  'MOCK_AUTH_ENABLED',
  'AGENTSTACK_ADMIN_USERNAME',
  'AGENTSTACK_ADMIN_PASSWORD_HASH',
  'AGENTSTACK_SESSION_SECRET',
] as const;

const SECRET = 'unit-test-session-secret-0123456789abcdef';
const snapshot = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

function requestWithCookie(cookie: string | null): Request {
  return new Request('http://127.0.0.1:3100/api/v1/dashboard', {
    headers: cookie ? { cookie } : undefined,
  });
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'production');
  process.env.AGENTSTACK_ADMIN_USERNAME = 'admin';
  process.env.AGENTSTACK_ADMIN_PASSWORD_HASH = hashAdminPassword('correct-horse-battery');
  process.env.AGENTSTACK_SESSION_SECRET = SECRET;
  clearLoginThrottle();
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const key of ENV_KEYS) {
    if (snapshot[key] === undefined) delete process.env[key];
    else process.env[key] = snapshot[key];
  }
});

describe('session cookie authentication (admin-only until IdP)', () => {
  it('refuses every request without a session in production', () => {
    process.env.MOCK_AUTH_ENABLED = 'true';
    expect(() => getLocalActor(requestWithCookie(null))).toThrow(AuthenticationError);
  });

  it('accepts a signed session cookie issued for the admin account', () => {
    const token = signSession({ id: 'admin:admin', role: 'approver' });
    expect(getLocalActor(requestWithCookie(`${SESSION_COOKIE_NAME}=${token}`))).toEqual({
      id: 'admin:admin',
      role: 'approver',
    });
  });

  it('rejects a tampered cookie', () => {
    const token = signSession({ id: 'admin:admin', role: 'approver' });
    const [prefix, payload, signature] = token.split('.');
    const forged = `${prefix}.${payload}.${signature.slice(0, -2)}aa`;
    expect(() => getLocalActor(requestWithCookie(`${SESSION_COOKIE_NAME}=${forged}`))).toThrow(AuthenticationError);
    expect(verifySessionToken(forged)).toBeNull();
  });

  it('rejects an expired session', () => {
    const token = signSession({ id: 'admin:admin', role: 'approver' }, -1000);
    expect(verifySessionToken(token)).toBeNull();
    expect(() => getLocalActor(requestWithCookie(`${SESSION_COOKIE_NAME}=${token}`))).toThrow(AuthenticationError);
  });

  it('rejects a cookie signed with another secret', () => {
    const token = signSession({ id: 'admin:admin', role: 'approver' });
    process.env.AGENTSTACK_SESSION_SECRET = 'a-completely-different-secret-0123456789ab';
    expect(verifySessionToken(token)).toBeNull();
  });

  it('refuses to issue a session when the signing secret is missing', () => {
    delete process.env.AGENTSTACK_SESSION_SECRET;
    expect(() => signSession({ id: 'admin:admin', role: 'approver' })).toThrow(AuthenticationError);
  });

  it('marks the cookie HttpOnly/SameSite=Lax and Secure in production only', () => {
    const token = signSession({ id: 'admin:admin', role: 'approver' });
    const cookie = sessionCookie(token);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Secure');
    vi.stubEnv('NODE_ENV', 'development');
    expect(sessionCookie(token)).not.toContain('Secure');
  });

  it('resolves actors from a raw cookie value for server components', () => {
    const token = signSession({ id: 'admin:admin', role: 'approver' });
    expect(actorFromSessionCookieValue(token)?.id).toBe('admin:admin');
    expect(actorFromSessionCookieValue(undefined)).toBeNull();
    expect(actorFromSessionCookieValue('not-a-token')).toBeNull();
  });
});

describe('admin credentials', () => {
  it('verifies the configured username and password', () => {
    expect(verifyAdminCredentials('admin', 'correct-horse-battery')).toBe(true);
  });

  it('rejects a wrong password', () => {
    expect(verifyAdminCredentials('admin', 'wrong-password')).toBe(false);
  });

  it('rejects a wrong username', () => {
    expect(verifyAdminCredentials('intruder', 'correct-horse-battery')).toBe(false);
  });

  it('rejects any credential while no admin hash is configured (fail closed)', () => {
    delete process.env.AGENTSTACK_ADMIN_PASSWORD_HASH;
    expect(adminAccountConfigured()).toBe(false);
    expect(verifyAdminCredentials('admin', 'correct-horse-battery')).toBe(false);
  });

  it('honours a custom admin username', () => {
    process.env.AGENTSTACK_ADMIN_USERNAME = 'cto-admin';
    expect(verifyAdminCredentials('cto-admin', 'correct-horse-battery')).toBe(true);
    expect(verifyAdminCredentials('admin', 'correct-horse-battery')).toBe(false);
  });

  it('never stores the password in the hash', () => {
    expect(process.env.AGENTSTACK_ADMIN_PASSWORD_HASH).not.toContain('correct-horse-battery');
    expect(process.env.AGENTSTACK_ADMIN_PASSWORD_HASH?.startsWith('scrypt$')).toBe(true);
  });
});

describe('login throttling', () => {
  it('allows attempts until the failure cap and then blocks', () => {
    const key = '127.0.0.1|admin';
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect(loginAttemptAllowed(key).allowed).toBe(true);
      recordLoginFailure(key);
    }
    const blocked = loginAttemptAllowed(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(loginAttemptAllowed(key, Date.now() + 16 * 60 * 60 * 1000).allowed).toBe(true);
  });

  it('clears the block after a successful sign-in', () => {
    const key = '127.0.0.1|admin';
    recordLoginFailure(key);
    clearLoginThrottle(key);
    expect(loginAttemptAllowed(key).allowed).toBe(true);
  });
});

describe('development mock fallback', () => {
  it('grants the fixed local approver only outside production', () => {
    vi.stubEnv('NODE_ENV', 'development');
    process.env.MOCK_AUTH_ENABLED = 'true';
    expect(getLocalActor(requestWithCookie(null))).toEqual({ id: 'local-developer', role: 'approver' });
  });

  it('is refused in production even when the flag is enabled', () => {
    vi.stubEnv('NODE_ENV', 'production');
    process.env.MOCK_AUTH_ENABLED = 'true';
    expect(() => getLocalActor(requestWithCookie(null))).toThrow(AuthenticationError);
  });

  it('is refused when the flag is disabled', () => {
    vi.stubEnv('NODE_ENV', 'development');
    process.env.MOCK_AUTH_ENABLED = 'false';
    expect(() => getLocalActor(requestWithCookie(null))).toThrow(AuthenticationError);
  });
});
