// Issue #159(d): ログイン失敗制限の共有化。
// 従来は auth.ts のプロセス内 Map で保持され、replica・再起動を跨いで
// ブルートフォース試行がリセットされた。共有ストレージ（login_throttle テーブル、
// migration 019）で数え、ACA revision の重複起動下でも制限が有効になる。
// client IP は Gateway が設定する信頼済みヘッダ（AGENTSTACK_TRUSTED_CLIENT_IP_HEADER）
// の値だけを使う。未設定なら X-Forwarded-For / X-Real-IP を一切信頼せず 'direct' に
// 倒す（旧実装の XFF 先頭値はクライアント偽装可能だった）。
import { query } from './db';

export const MAX_LOGIN_FAILURES = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_BLOCK_MS = 15 * 60 * 1000;

/** 信頼済み client IP（Gateway 設定ヘッダの右端値。未設定なら 'direct'）。 */
export function trustedClientIp(request: Request): string {
  const header = process.env.AGENTSTACK_TRUSTED_CLIENT_IP_HEADER?.trim().toLowerCase();
  if (!header) return 'direct';
  const value = request.headers.get(header)?.trim();
  if (!value) return 'direct';
  // 右端を使う: 信頼できる Gateway が最後に付与した値。クライアント supply の
  // 左端値（偽装可能）は無視する。Gateway が単一値を設定する場合は同じ。
  const parts = value.split(',').map((part) => part.trim()).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : 'direct';
}

export function throttleKeyFor(request: Request, username: string): string {
  return `${trustedClientIp(request)}|${username}`;
}

type ThrottleRow = { failures: number; window_start: Date; blocked_until: Date | null };

/**
 * 試行を許可するか。ブロック中なら 429 相当の retryAfterMs を返す。
 * 解除済み・ウィンドウ超過の行は削除して数え直す（旧インメモリ実装と同じ）。
 * DB 障害時は例外が伝播しルート側で 503（fail-closed: 制限を迂回させない）。
 */
export async function loginAttemptAllowed(key: string, now = Date.now()): Promise<{ allowed: boolean; retryAfterMs: number }> {
  const result = await query<ThrottleRow>(
    'SELECT failures, window_start, blocked_until FROM login_throttle WHERE throttle_key = $1',
    [key],
  );
  const row = result.rows[0];
  if (!row) return { allowed: true, retryAfterMs: 0 };
  const blockedUntil = row.blocked_until ? row.blocked_until.getTime() : 0;
  if (blockedUntil > now) return { allowed: false, retryAfterMs: blockedUntil - now };
  if (blockedUntil > 0 || now - row.window_start.getTime() > LOGIN_WINDOW_MS) {
    await query('DELETE FROM login_throttle WHERE throttle_key = $1', [key]);
  }
  return { allowed: true, retryAfterMs: 0 };
}

/**
 * 失敗 1 回を記録。単一ステートメントのアトミック upsert で replica 同時実行にも
 * 安全（ウィンドウ内なら +1、ウィンドウ外なら 1 にリセット、上限到達でブロック）。
 */
export async function recordLoginFailure(key: string, now = Date.now()): Promise<void> {
  await query(
    `INSERT INTO login_throttle (throttle_key, failures, window_start, blocked_until)
     VALUES ($1, 1, to_timestamp($2 / 1000.0),
       CASE WHEN 1 >= $5 THEN to_timestamp(($2 + $4) / 1000.0) END)
     ON CONFLICT (throttle_key) DO UPDATE SET
       failures = CASE WHEN login_throttle.window_start >= to_timestamp(($2 - $3) / 1000.0)
                       THEN login_throttle.failures + 1 ELSE 1 END,
       window_start = CASE WHEN login_throttle.window_start >= to_timestamp(($2 - $3) / 1000.0)
                           THEN login_throttle.window_start ELSE to_timestamp($2 / 1000.0) END,
       blocked_until = CASE WHEN (CASE WHEN login_throttle.window_start >= to_timestamp(($2 - $3) / 1000.0)
                                       THEN login_throttle.failures + 1 ELSE 1 END) >= $5
                            THEN to_timestamp(($2 + $4) / 1000.0) END`,
    [key, now, LOGIN_WINDOW_MS, LOGIN_BLOCK_MS, MAX_LOGIN_FAILURES],
  );
}

/** 成功時（または鍵単位／全体）の制限クリア。 */
export async function clearLoginThrottle(key?: string): Promise<void> {
  if (key) await query('DELETE FROM login_throttle WHERE throttle_key = $1', [key]);
  else await query('DELETE FROM login_throttle');
}