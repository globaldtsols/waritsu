-- Issue #159(d): ログイン失敗回数の共有化。
-- 従来はプロセス内 Map で保持され、replica・再起動を跨いで制限がリセットされた。
-- 共有ストレージ（このテーブル）で数えることで、ACA revision の重複起動下でも
-- ブルートフォース試行が replica 横断でカウントされる。
--
--   semantics（src/server/login-throttle.ts の状態機械と対応）:
--   failures       … 計測ウィンドウ内の失敗回数
--   window_start   … 現在の計測ウィンドウの開始（ウィンドウ超えで数え直し）
--   blocked_until  … 上限（5 回）到達時のブロック解除時刻（未ブロックなら NULL）
CREATE TABLE IF NOT EXISTS login_throttle (
  throttle_key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL CHECK (failures >= 0),
  window_start TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  blocked_until TIMESTAMPTZ
);