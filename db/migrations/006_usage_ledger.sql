-- PH8（Issue #12）: 利用量台帳と上限ポリシー
-- 台帳は追記専用の事実表。プロバイダ計測が必要な token/cost は行を作らない
-- （未取得を 0 で偽らない方針・HR14-05）。
CREATE TABLE IF NOT EXISTS usage_records (
  id BIGSERIAL PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  metric TEXT NOT NULL CHECK (metric IN ('tool_call_proposed', 'intervention', 'active_seconds')),
  quantity NUMERIC NOT NULL CHECK (quantity >= 0),
  source TEXT NOT NULL CHECK (source IN ('api', 'worker')),
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS usage_records_session ON usage_records(session_id, metric);
CREATE INDEX IF NOT EXISTS usage_records_metric ON usage_records(metric, occurred_at);

-- 人の判断の待機時間計測用（PH8）。worker が resolved にする時点で記録する。
ALTER TABLE interaction_requests ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

-- 上限ポリシー（P13 暫定値は 2026-12-11 基準・PM 一任の模擬決定で seed）。0 は無制限。
ALTER TABLE agent_definition_versions ADD COLUMN IF NOT EXISTS max_active_minutes INTEGER NOT NULL DEFAULT 0 CHECK (max_active_minutes BETWEEN 0 AND 1440);

-- 上限到達時の猶予窓。人間の「上限維持」等の判断で extension を付与し、期限超過で再警告する。
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS limit_extension_until TIMESTAMPTZ;
