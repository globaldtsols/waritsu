import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  actorFromSessionCookieValue,
  adminAccountConfigured,
  AuthenticationError,
  clearLoginThrottle,
  emergencyLoginEnabled,
  getLocalActor,
  hashAdminPassword,
  loginAttemptAllowed,
  recordLoginFailure,
  SESSION_COOKIE_NAME,
  sessionCookie,
  signSession,
  verifyAdminCredentials,
  verifySessionToken,
  issueSession,
  sessionTokenDetails,
  adminMfaConfigured,
  verifyTotpCodeForAdmin,
} from './auth';
import { totpCode } from './totp';

const ENV_KEYS = [
  'MOCK_AUTH_ENABLED',
  'AGENTSTACK_ADMIN_USERNAME',
  'AGENTSTACK_ADMIN_PASSWORD_HASH',
  'AGENTSTACK_EMERGENCY_LOGIN_ENABLED',
  'AGENTSTACK_SESSION_SECRET',
  'AGENTSTACK_ADMIN_TOTP_SECRET',
] as const;

// RFC 6238 付録 B（SHA-1）のテストシークレット（ascii "12345678901234567890"）。
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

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

describe('emergency login flag (#106)', () => {
  it('is disabled by default (fail closed)', () => {
    delete process.env.AGENTSTACK_EMERGENCY_LOGIN_ENABLED;
    expect(emergencyLoginEnabled()).toBe(false);
  });

  it('is enabled only for the value true (trimmed, case-insensitive)', () => {
    process.env.AGENTSTACK_EMERGENCY_LOGIN_ENABLED = 'true';
    expect(emergencyLoginEnabled()).toBe(true);
    process.env.AGENTSTACK_EMERGENCY_LOGIN_ENABLED = ' TRUE ';
    expect(emergencyLoginEnabled()).toBe(true);
  });

  it('rejects other truthy-looking values', () => {
    for (const value of ['1', 'yes', 'on', 'false', '']) {
      process.env.AGENTSTACK_EMERGENCY_LOGIN_ENABLED = value;
      expect(emergencyLoginEnabled()).toBe(false);
    }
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

describe('session IdP groups payload (#48)', () => {
  it('round-trips IdP groups through a signed session token', () => {
    const token = signSession({ id: 'idp:alice@example.com', role: 'approver', idpGroups: ['RMG_Waritsu_admin'] });
    expect(verifySessionToken(token)).toEqual({
      id: 'idp:alice@example.com',
      role: 'approver',
      idpGroups: ['RMG_Waritsu_admin'],
    });
  });

  it('leaves idpGroups undefined for tokens without the claim', () => {
    const token = signSession({ id: 'admin:admin', role: 'approver' });
    const actor = verifySessionToken(token);
    expect(actor).toEqual({ id: 'admin:admin', role: 'approver' });
    expect(actor?.idpGroups).toBeUndefined();
  });

  it('keeps an empty group claim distinct from a missing claim', () => {
    const token = signSession({ id: 'idp:bob@example.com', role: 'operator', idpGroups: [] });
    expect(verifySessionToken(token)?.idpGroups).toEqual([]);
  });

  it('rejects a group claim that violates the payload contract', () => {
    const secret = process.env.AGENTSTACK_SESSION_SECRET!;
    const tampered = (payload: object) => {
      const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const signature = createHmac('sha256', secret).update(encoded).digest('base64url');
      return `as1.${encoded}.${signature}`;
    };
    // 要素が文字列でない
    expect(verifySessionToken(tampered({ uid: 'idp:x', role: 'operator', exp: Date.now() + 60_000, g: [1] }))).toBeNull();
    // 上限超過
    expect(verifySessionToken(tampered({ uid: 'idp:x', role: 'operator', exp: Date.now() + 60_000, g: Array.from({ length: 51 }, (_, i) => `g${i}`) }))).toBeNull();
    // 空文字列のグループ
    expect(verifySessionToken(tampered({ uid: 'idp:x', role: 'operator', exp: Date.now() + 60_000, g: [''] }))).toBeNull();
  });
});

describe('issueSession / sid (#85)', () => {
  it('issues a token with a 32-hex sid and matching details', () => {
    const issued = issueSession({ id: 'admin:admin', role: 'approver' });
    expect(issued.sid).toMatch(/^[0-9a-f]{32}$/);
    expect(issued.expiresAt).toBeGreaterThan(Date.now());
    const details = sessionTokenDetails(issued.token);
    expect(details?.sid).toBe(issued.sid);
    expect(details?.actor).toEqual({ id: 'admin:admin', role: 'approver' });
    expect(details?.expiresAt).toBe(issued.expiresAt);
  });

  it('signSession wrapper also embeds a sid', () => {
    const token = signSession({ id: 'admin:admin', role: 'approver' });
    expect(sessionTokenDetails(token)?.sid).toMatch(/^[0-9a-f]{32}$/);
  });

  it('accepts legacy tokens without a sid claim (sid stays undefined)', () => {
    // デプロイ前に発行された sid 無しトークンは actor 検証は通り、sid は undefined。
    // proxy は sid を持たないトークンを失効扱い（fail-closed）して再ログインを促す。
    const secret = process.env.AGENTSTACK_SESSION_SECRET!;
    const encoded = Buffer.from(JSON.stringify({ uid: 'admin:admin', role: 'approver', exp: Date.now() + 60_000 })).toString('base64url');
    const signature = createHmac('sha256', secret).update(encoded).digest('base64url');
    const details = sessionTokenDetails(`as1.${encoded}.${signature}`);
    expect(details?.sid).toBeUndefined();
    expect(details?.actor).toEqual({ id: 'admin:admin', role: 'approver' });
  });

  it('treats a malformed sid claim as missing (proxy fail-closes)', () => {
    const secret = process.env.AGENTSTACK_SESSION_SECRET!;
    const encoded = Buffer.from(JSON.stringify({ uid: 'admin:admin', role: 'approver', exp: Date.now() + 60_000, sid: 'not-a-sid' })).toString('base64url');
    const signature = createHmac('sha256', secret).update(encoded).digest('base64url');
    const details = sessionTokenDetails(`as1.${encoded}.${signature}`);
    expect(details?.sid).toBeUndefined();
    expect(details?.actor).toEqual({ id: 'admin:admin', role: 'approver' });
  });
});

describe('admin MFA (TOTP) (#85)', () => {
  it('reports MFA configured only for a valid base32 secret', () => {
    delete process.env.AGENTSTACK_ADMIN_TOTP_SECRET;
    expect(adminMfaConfigured()).toBe(false);
    process.env.AGENTSTACK_ADMIN_TOTP_SECRET = 'not-valid!!';
    expect(adminMfaConfigured()).toBe(false);
    process.env.AGENTSTACK_ADMIN_TOTP_SECRET = ` ${RFC_SECRET} `;
    expect(adminMfaConfigured()).toBe(true);
  });

  it('rejects valid base32 secrets below the entropy floor (160 bits)', () => {
    process.env.AGENTSTACK_ADMIN_TOTP_SECRET = 'AAAAAAAA';
    expect(adminMfaConfigured()).toBe(false);
    process.env.AGENTSTACK_ADMIN_TOTP_SECRET = 'MFRGG===';
    expect(adminMfaConfigured()).toBe(false);
    // RFC_SECRET（32 文字 = 20 バイト）は下限ちょうどで許容する
    process.env.AGENTSTACK_ADMIN_TOTP_SECRET = RFC_SECRET;
    expect(adminMfaConfigured()).toBe(true);
  });

  it('fails closed when no secret is configured', () => {
    delete process.env.AGENTSTACK_ADMIN_TOTP_SECRET;
    expect(verifyTotpCodeForAdmin(totpCode(RFC_SECRET))).toBe(false);
  });

  it('verifies codes against the configured secret only', () => {
    process.env.AGENTSTACK_ADMIN_TOTP_SECRET = RFC_SECRET;
    expect(verifyTotpCodeForAdmin(totpCode(RFC_SECRET))).toBe(true);
    // 別シークレットの有効なコードは受け付けない
    const otherSecret = 'GEZDGGBRHAIDFNRSWXI5SNOBXE======';
    expect(verifyTotpCodeForAdmin(totpCode(otherSecret))).toBe(false);
    expect(verifyTotpCodeForAdmin('000000')).toBe(false);
  });
});
