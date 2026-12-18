// Issue #159(d): ログイン失敗制限の共有ストア版テスト。
// ./db をメモリ型のフェイクで置き換え、SQL の分岐ごとに旧インメモリ実装と
// 同一の意味論（上限 5 回 / 15 分ウィンドウ / 15 分ブロック）を確認する。
// 実 PostgreSQL に対する検証は scripts/login-throttle-check.ts を参照。
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./db', async () => {
  type Rec = { failures: number; windowStart: number; blockedUntil: number };
  const store = new Map<string, Rec>();
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('SELECT failures')) {
      const rec = store.get(params[0] as string);
      return {
        rows: rec
          ? [
              {
                failures: rec.failures,
                window_start: new Date(rec.windowStart),
                blocked_until: rec.blockedUntil > 0 ? new Date(rec.blockedUntil) : null,
              },
            ]
          : [],
      };
    }
    if (sql.startsWith('DELETE FROM login_throttle WHERE')) {
      store.delete(params[0] as string);
      return { rows: [], rowCount: 0 };
    }
    if (sql.startsWith('DELETE FROM login_throttle')) {
      store.clear();
      return { rows: [], rowCount: 0 };
    }
    if (sql.startsWith('INSERT INTO login_throttle')) {
      // 本物の SQL の CASE 式と同じ意味論: ウィンドウ内なら +1、外なら 1 にリセット。
      const [key, now, windowMs, blockMs, max] = params as [string, number, number, number, number];
      const prev = store.get(key);
      const inWindow = prev !== undefined && now - prev.windowStart <= windowMs;
      const failures = inWindow ? prev.failures + 1 : 1;
      store.set(key, {
        failures,
        windowStart: inWindow ? prev.windowStart : now,
        blockedUntil: failures >= max ? now + blockMs : 0,
      });
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`unexpected SQL in fake db: ${sql}`);
  });
  return { query };
});

import { query } from './db';
import {
  clearLoginThrottle,
  loginAttemptAllowed,
  recordLoginFailure,
  throttleKeyFor,
  trustedClientIp,
} from './login-throttle';

const TRUSTED_IP_ENV = 'AGENTSTACK_TRUSTED_CLIENT_IP_HEADER';

beforeEach(async () => {
  vi.unstubAllEnvs();
  delete process.env[TRUSTED_IP_ENV];
  // フェイクストアを空にする（モックの query 実装は維持したまま全削除）。
  await clearLoginThrottle();
});

describe('trustedClientIp', () => {
  function requestWith(header: string, value: string | null): Request {
    const headers = new Headers();
    if (value !== null) headers.set(header, value);
    return new Request('https://example.test/api/v1/auth/login', { headers });
  }

  it('falls back to direct when the trusted header env is unset', () => {
    // 旧実装は X-Forwarded-For を無条件に信じていた。未設定なら何も信頼しない。
    const request = requestWith('x-forwarded-for', '1.2.3.4');
    expect(trustedClientIp(request)).toBe('direct');
  });

  it('falls back to direct when the env is empty or blank', () => {
    vi.stubEnv(TRUSTED_IP_ENV, '   ');
    expect(trustedClientIp(requestWith('x-forwarded-for', '1.2.3.4'))).toBe('direct');
  });

  it('uses the configured header value', () => {
    vi.stubEnv(TRUSTED_IP_ENV, 'X-Forwarded-For');
    const request = requestWith('x-forwarded-for', ' 203.0.113.7 ');
    expect(trustedClientIp(request)).toBe('203.0.113.7');
  });

  it('takes the rightmost value the gateway appended, ignoring spoofable leftmost values', () => {
    vi.stubEnv(TRUSTED_IP_ENV, 'x-forwarded-for');
    const request = requestWith('x-forwarded-for', '1.1.1.1, 2.2.2.2, 198.51.100.9');
    expect(trustedClientIp(request)).toBe('198.51.100.9');
  });

  it('ignores headers that are not configured as trusted', () => {
    vi.stubEnv(TRUSTED_IP_ENV, 'x-forwarded-for');
    expect(trustedClientIp(requestWith('x-real-ip', '9.9.9.9'))).toBe('direct');
  });

  it('falls back to direct when the configured header is missing', () => {
    vi.stubEnv(TRUSTED_IP_ENV, 'X-Forwarded-For');
    expect(trustedClientIp(requestWith('x-forwarded-for', null))).toBe('direct');
  });
});

describe('throttleKeyFor', () => {
  it('combines trusted ip and username', () => {
    vi.stubEnv(TRUSTED_IP_ENV, 'X-Forwarded-For');
    const request = new Request('https://example.test/', { headers: { 'x-forwarded-for': '203.0.113.7' } });
    expect(throttleKeyFor(request, 'admin')).toBe('203.0.113.7|admin');
  });
});

describe('shared failure counting', () => {
  it('allows attempts until the failure cap and then blocks', async () => {
    const key = '203.0.113.7|admin';
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect((await loginAttemptAllowed(key)).allowed).toBe(true);
      await recordLoginFailure(key);
    }
    const blocked = await loginAttemptAllowed(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    // 16 分後（ブロック 15 分を超過）は再試行可能。
    expect((await loginAttemptAllowed(key, Date.now() + 16 * 60 * 60 * 1000)).allowed).toBe(true);
  });

  it('clears the block for one key after a successful sign-in', async () => {
    const key = '203.0.113.7|admin';
    await recordLoginFailure(key);
    await clearLoginThrottle(key);
    expect((await loginAttemptAllowed(key)).allowed).toBe(true);
  });

  it('clears every key without an argument', async () => {
    await recordLoginFailure('a|admin');
    await recordLoginFailure('b|admin');
    await clearLoginThrottle();
    expect((await loginAttemptAllowed('a|admin')).allowed).toBe(true);
    expect((await loginAttemptAllowed('b|admin')).allowed).toBe(true);
  });

  it('resets the counter once the counting window has passed', async () => {
    const key = '198.51.100.9|admin';
    const t0 = Date.now();
    for (let attempt = 0; attempt < 4; attempt += 1) await recordLoginFailure(key, t0 + attempt);
    // 4 回のみではブロックされない。
    expect((await loginAttemptAllowed(key, t0 + 4)).allowed).toBe(true);
    // ウィンドウ（15 分）経過後の 1 回目は fresh になるためブロックされない。
    await recordLoginFailure(key, t0 + 16 * 60 * 1000);
    expect((await loginAttemptAllowed(key, t0 + 16 * 60 * 1000 + 1)).allowed).toBe(true);
  });

  it('keeps counting within the window', async () => {
    const key = '198.51.100.9|admin';
    const t0 = Date.now();
    for (let attempt = 0; attempt < 4; attempt += 1) await recordLoginFailure(key, t0 + attempt);
    await recordLoginFailure(key, t0 + 60 * 1000); // ウィンドウ内の 5 回目
    const blocked = await loginAttemptAllowed(key, t0 + 60 * 1000 + 1);
    expect(blocked.allowed).toBe(false);
  });

  it('fails closed when the store is unavailable (route maps it to 503)', async () => {
    vi.mocked(query).mockRejectedValueOnce(new Error('database is down'));
    await expect(loginAttemptAllowed('x|admin')).rejects.toThrow('database is down');
    vi.mocked(query).mockRejectedValueOnce(new Error('database is down'));
    await expect(recordLoginFailure('x|admin')).rejects.toThrow('database is down');
  });
});