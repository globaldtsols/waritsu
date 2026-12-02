-- Issue #36 Tier0（エスカレーションレビュー R1 minor・診断可能性）:
-- lease を握っている driver プロセスの識別子（診断専用。正しさの判定には使わない）。
-- クラッシュした driver の turn 占有を「どのプロセスが最後に握っていたか」で特定できるようにする。
-- 冪等（再実行可）。
ALTER TABLE strata_turns
  ADD COLUMN IF NOT EXISTS lease_owner TEXT;
