// Issue #85: セッションレジストリ（auth_sessions テーブル）のアクセス層。
// proxy.ts（Next 16・node ランタイム）からも import するため、
// db.ts のような module top-level throw を行わず、pool を遅延生成する。
// 接続情報は db.ts の慣習（DATABASE_URL）に合わせる。max・タイムアウトは
// db.ts の値（pool 10 / workerPool 5）を流用せず、proxy 全経路で待つ時間を
// 切り詰める目的で小さく・速くフォールバックさせる値にしている。
import { Pool } from 'pg';

let pool: Pool | undefined;

function getPool(): Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is required for the session registry');
    pool = new Pool({
      connectionString,
      max: 8,
      // proxy（全 API/ページ）の経路でも使うため、接続待ち・クエリ待ちを
      // 無制限に伸ばさない（DB 障害時に 503 へ素早くフォールバックさせる）。
      connectionTimeoutMillis: 5_000,
      options: '-c statement_timeout=10000 -c lock_timeout=5000',
    });
    // idle エラーはリッスンしないと未処理の例外になる（到達不能時のログのみ）。
    pool.on('error', (error) => {
      console.error('[session-registry] idle client error', { message: error.message });
    });
  }
  return pool;
}

// 失効済み・期限切れ行の保持期間（runbook-idp §4 に記載）。
const SESSION_RETENTION_MS = 24 * 60 * 60 * 1000;

// 保持期間を超えた行を削除する（ベストエフォート）。
// 失敗してもセッション処理を壊さない（ログのみ）。register/revoke の度に
// 呼ぶため、削除は 1000 行までとして large delete によるロック長期化を避ける。
// 条件は COALESCE ではなく OR 形にする（COALESCE 形は index scan を妨げるため）。
async function purgeExpiredSessions(): Promise<void> {
  try {
    await getPool().query(
      `DELETE FROM auth_sessions
       WHERE id IN (
         SELECT id FROM auth_sessions
         WHERE (
           (revoked_at IS NOT NULL AND revoked_at < clock_timestamp() - ($1 || ' milliseconds')::interval)
           OR (revoked_at IS NULL AND expires_at < clock_timestamp() - ($1 || ' milliseconds')::interval)
         )
         LIMIT 1000
       )`,
      [String(SESSION_RETENTION_MS)],
    );
  } catch (error) {
    console.error('[session-registry] session purge failed', { message: error instanceof Error ? error.message : String(error) });
  }
}

export type AuthMethod = 'emergency_password' | 'oidc';

export type ActiveSession = {
  id: string;
  userId: string;
  role: 'operator' | 'approver';
  authMethod: AuthMethod;
  userAgent: string | null;
  issuedAt: string;
  expiresAt: string;
};

export async function registerSession(input: {
  sid: string;
  userId: string;
  role: 'operator' | 'approver';
  authMethod: AuthMethod;
  userAgent?: string | null;
  expiresAt: number; // epoch ms（トークンの exp と一致させる）
}): Promise<void> {
  await getPool().query(
    `INSERT INTO auth_sessions (id, user_id, role, auth_method, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5, to_timestamp($6 / 1000.0))`,
    [input.sid, input.userId, input.role, input.authMethod, input.userAgent ?? null, input.expiresAt],
  );
  void purgeExpiredSessions();
}

// proxy の失効強制で使用。revoked_at IS NULL かつ expires_at 未来のときだけ true。
// 行が無い（legacy sid・他環境発行）場合も false ＝ fail-closed。
export async function isSessionActive(sid: string): Promise<boolean> {
  const result = await getPool().query(
    `SELECT 1 FROM auth_sessions
     WHERE id = $1 AND revoked_at IS NULL AND expires_at > clock_timestamp()`,
    [sid],
  );
  return (result.rowCount ?? 0) > 0;
}

export type RevokeResult = 'revoked' | 'already_revoked' | 'not_found';

export async function revokeSession(sid: string, revokedBy: string): Promise<RevokeResult> {
  const result = await getPool().query(
    `UPDATE auth_sessions SET revoked_at = clock_timestamp(), revoked_by = $2
     WHERE id = $1 AND revoked_at IS NULL`,
    [sid, revokedBy],
  );
  if (result.rowCount) return 'revoked';
  // UPDATE が 0 行なら失効済みか行なし。存在確認で区別する。
  const exists = await getPool().query(`SELECT 1 FROM auth_sessions WHERE id = $1`, [sid]);
  return (exists.rowCount ?? 0) > 0 ? 'already_revoked' : 'not_found';
}

// current（自分自身のセッション）除く全アクティブセッションを失効する（インシデント用）。
// 期限切れ行は失効操作の対象外（count に含めず、purge に委ねる）。
export async function revokeAllSessions(currentSid: string | null, revokedBy: string): Promise<number> {
  const result = await getPool().query(
    `UPDATE auth_sessions SET revoked_at = clock_timestamp(), revoked_by = $2
     WHERE revoked_at IS NULL AND expires_at > clock_timestamp()
       AND ($1::text IS NULL OR id <> $1)`,
    [currentSid, revokedBy],
  );
  void purgeExpiredSessions();
  return result.rowCount ?? 0;
}

export async function listActiveSessions(currentSid: string | null): Promise<Array<ActiveSession & { current: boolean }>> {
  const result = await getPool().query(
    `SELECT id, user_id, role, auth_method, user_agent,
            issued_at::text AS issued_at, expires_at::text AS expires_at
     FROM auth_sessions
     WHERE revoked_at IS NULL AND expires_at > clock_timestamp()
     ORDER BY issued_at DESC`,
  );
  return result.rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    role: row.role,
    authMethod: row.auth_method,
    userAgent: row.user_agent,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    current: currentSid !== null && row.id === currentSid,
  }));
}
