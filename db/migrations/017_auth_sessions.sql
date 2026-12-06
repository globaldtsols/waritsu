-- Issue #85: サーバー側セッションレジストリ。
-- ステートレス署名 Cookie（有効期限 12h）では即時失効できないため、ログイン時に
-- 発行トークン内のランダム sid を登録し、失効・一覧表示・proxy による失効強制に使う。
-- id はトークン内 sid と 1:1。revoked_at が非 NULL なら即時失効済み。
CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('operator', 'approver')),
  auth_method TEXT NOT NULL CHECK (auth_method IN ('emergency_password', 'oidc')),
  user_agent TEXT,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT
);

-- アクティブセッション一覧（管理画面・revoke-all）用の部分インデックス。
CREATE INDEX IF NOT EXISTS auth_sessions_active_idx
  ON auth_sessions (issued_at DESC)
  WHERE revoked_at IS NULL;
