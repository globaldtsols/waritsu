-- Issue #69（P13 PO 承認 2026-11-30）: クラウド LLM 月次予算（既定 100,000 円/ワークスペース、
-- 集計窓は UTC 暦月）。費用はオンプレ上限なし（使用時間記録のみ・2026-11-28 決定の再確認）。
-- 予算上限の値そのものは admin_settings の 'budget.cloud_monthly_limit_jpy' に保存し、
-- 未設定時はコード側既定値（src/server/budget-settings.ts）を使う。このマイグレーションでは
-- 利用量台帳の metric 制約だけを拡張する（費用記録 cost_jpy の受け入れ準備）。
-- 未取得を 0 と扱わない規則（HR14-05）は不変: 費用計測源（プロバイダ単価）が未実装のうちは
-- cost_jpy 行が作られず、強制は「計測記録が存在する場合のみ」発火する。
-- 冪等（再実行可）。
ALTER TABLE usage_records DROP CONSTRAINT IF EXISTS usage_records_metric_check;
ALTER TABLE usage_records ADD CONSTRAINT usage_records_metric_check
  CHECK (metric IN ('tool_call_proposed', 'intervention', 'active_seconds', 'tokens_prompt', 'tokens_completion', 'cost_jpy'));
