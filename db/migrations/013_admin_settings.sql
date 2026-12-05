-- Issue #94（PO 指示: 管理画面から Strata エンドポイントを設定する）:
-- 管理者（approver ロール）がダッシュボードの管理メニューから Strata 接続設定を
-- 保存するテーブル。env 変数の代替・上書きとして worker 起動時に読み込まれる。
-- setting_key: 'strata.base_url' | 'strata.api_key' | 'strata.model' |
--              'strata.timeout_ms' | 'strata.access_client_id' | 'strata.access_client_secret'
-- 注意: 秘密値（api_key / access_client_secret）は平文で保存する（2026-11-28 決定。
-- Key Vault 等への移行は後続課題）。DB 自体のアクセスはアプリと同じ DB 権限に閉じる。
-- 冪等（再実行可）。
CREATE TABLE IF NOT EXISTS admin_settings (
  setting_key   TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_by    TEXT NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
