-- Issue #81（P12 実装追随）: Agent 定義版ごとの承認有効期限（分）。
-- P12 決定: 既定 240 分（4 時間）。上限 1440（24 時間）は max_active_minutes（006）と同じ上限。
-- 失効判定は DB 時計（clock_timestamp()）を正とする。interaction_requests.expires_at と
-- tool_approvals.expires_at は「発行時点（提案/決定）＋ピン中定義の TTL」で別々に算出する。
ALTER TABLE agent_definition_versions
  ADD COLUMN IF NOT EXISTS approval_ttl_minutes INTEGER NOT NULL DEFAULT 240
  CHECK (approval_ttl_minutes BETWEEN 1 AND 1440);
