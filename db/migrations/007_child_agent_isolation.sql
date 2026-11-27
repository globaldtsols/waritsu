-- PH9（Issue #8）: 子エージェント検知・隔離（AT13）
-- 隔離単位は Session（Q03 で確定）。検知はアダプター契約フック（Adapter 申告）を正とする。
-- 「抑制根拠なし」の定義: エージェント定義の allowed_child_agents ホワイトリスト、
-- または人間の判断 interaction ID（一件ごとに都度根拠）。根拠のない子は隔離し、
-- 判断が着くまで同一 Session の以降の子発生報告を拒否して新規起動を止める。

ALTER TABLE agent_definition_versions
  ADD COLUMN IF NOT EXISTS allowed_child_agents TEXT[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS child_agent_events (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  provider TEXT NOT NULL,
  child_ref TEXT NOT NULL,              -- Adapter が申告した子エージェントの識別子
  child_kind TEXT NOT NULL,             -- 子エージェント種別（ホワイトリスト照合に使う）
  state TEXT NOT NULL CHECK (state IN ('detected', 'isolated', 'human_allowed', 'human_denied', 'refused_while_isolated')),
  suppression_basis TEXT,               -- 抑制根拠: definition:<id> または decision:<interaction_id>
  interaction_id TEXT,                  -- 予期せぬ子で立てた人間判断要求
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ,
  UNIQUE (session_id, child_ref)
);

CREATE INDEX IF NOT EXISTS child_agent_events_session ON child_agent_events(session_id, state);
