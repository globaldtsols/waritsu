-- Issue #40（PH10/G3）: Strata（live）ランタイムの Provider turn 台帳と usage 拡張。
-- turn は「クレーム→Provider 呼び出し→結果 commit」の 2 段で扱う（CTO 助言: 単一 txn 内
-- 呼び出しはクレームにならない）。lease 過期の in_progress は in_doubt 扱いで再試行可
-- （チャット呼び出しは read 相当）。台帳書き込みは commit 時のみ（exactly-once）。
CREATE TABLE IF NOT EXISTS strata_turns (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  turn INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('in_progress', 'completed', 'failed', 'superseded')) DEFAULT 'in_progress',
  claim_token TEXT NOT NULL,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lease_seconds INTEGER NOT NULL DEFAULT 120,
  content TEXT,
  tool_calls JSONB,
  usage_jsonb JSONB,
  finish_reason TEXT,
  model TEXT,
  interaction_id TEXT,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, turn)
);
CREATE INDEX IF NOT EXISTS strata_turns_session ON strata_turns(session_id, turn);

-- turn token 計上用。既存の 3 metric 以外を受け入れるため CHECK を拡張する
-- （usage API の表示対象は従来の 3 metric のまま。token は記録のみ・未表示）。
ALTER TABLE usage_records DROP CONSTRAINT IF EXISTS usage_records_metric_check;
ALTER TABLE usage_records ADD CONSTRAINT usage_records_metric_check
  CHECK (metric IN ('tool_call_proposed', 'intervention', 'active_seconds', 'tokens_prompt', 'tokens_completion'));
ALTER TABLE usage_records DROP CONSTRAINT IF EXISTS usage_records_source_check;
ALTER TABLE usage_records ADD CONSTRAINT usage_records_source_check
  CHECK (source IN ('api', 'worker', 'strata_runtime'));
