-- Issue #68: P13 人間承認値の反映（稼働時間上限マトリクス・環境/作業種別列）。
-- 承認マトリクス（2026-11-30 PO 承認）:
--   オンプレ LLM 環境 × コード開発 480 分 / × 非コード開発 240 分
--   クラウド（Foundry 等）× コード開発 60 分 / × 非コード開発 30 分
-- 実効上限 = 定義 max_active_minutes>0 なら LEAST(定義値, マトリクス値)、0 ならマトリクス値。
-- 猶予窓 15 分は変更なし。オンプレでは費用上限を設けず稼働時間を記録のみ（費用上限の
-- 設定画面・クラウド月次予算 10 万円は Issue #69 で別途実装）。

-- 実行環境はスロットの明示列で保持する（プロバイダ名の文字列マッチは行わない）。
ALTER TABLE agent_slots ADD COLUMN IF NOT EXISTS runtime_environment TEXT NOT NULL DEFAULT 'on_prem'
  CHECK (runtime_environment IN ('on_prem', 'cloud'));

-- 定義の作業種別。コード開発作業か否かで承認マトリクスを選ぶ。
ALTER TABLE agent_definition_versions ADD COLUMN IF NOT EXISTS work_type TEXT NOT NULL DEFAULT 'code_development'
  CHECK (work_type IN ('code_development', 'non_code_development'));

CREATE TABLE IF NOT EXISTS usage_limit_policies (
  runtime_environment TEXT NOT NULL CHECK (runtime_environment IN ('on_prem', 'cloud')),
  work_type TEXT NOT NULL CHECK (work_type IN ('code_development', 'non_code_development')),
  max_active_minutes INTEGER NOT NULL CHECK (max_active_minutes BETWEEN 1 AND 1440),
  updated_by TEXT NOT NULL DEFAULT 'p13_approval',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (runtime_environment, work_type)
);

-- 承認マトリクス seed（人間承認値。既存行は上書きしない）。
INSERT INTO usage_limit_policies (runtime_environment, work_type, max_active_minutes) VALUES
  ('on_prem', 'code_development', 480),
  ('on_prem', 'non_code_development', 240),
  ('cloud', 'code_development', 60),
  ('cloud', 'non_code_development', 30)
ON CONFLICT (runtime_environment, work_type) DO NOTHING;

-- 2026-12-11 暫定値（engineer 15 分）の正規化: 稼働時間上限はマトリクス由来とするため
-- シード定義の暫定値は 0（=マトリクス適用）に戻す。実在 DB の既存 seed 行のみ対象。
UPDATE agent_definition_versions
SET max_active_minutes = 0
WHERE id = 'agentdef-engineer-v1' AND created_by = 'seed' AND max_active_minutes = 15;
