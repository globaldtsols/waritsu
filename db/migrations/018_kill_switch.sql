-- Issue #159(b): kill switch の停止状態を共有ストレージ（DB）で評価する。
-- 従来はプロセス環境変数（AGENTSTACK_KILL_SWITCH）のみで、ACA revision の重複起動
-- や replica 構成で「止めたのに動き続ける」（NFR02 破損）が起き得た。
-- singleton 行（id = TRUE）1 行 only。env は「常に停止」のローカル即時オーバーライドとして
-- 残す（env=1|true で停止）。DB フラグの解除は共有ストレージでのみ行い、全 replica に
-- 反映されるようにする（env では DB フラグを解除できない）。
-- 冪等（再実行可）。
CREATE TABLE IF NOT EXISTS kill_switch_state (
  id         BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  active     BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

INSERT INTO kill_switch_state (id, active, updated_by)
VALUES (TRUE, FALSE, 'system')
ON CONFLICT (id) DO NOTHING;