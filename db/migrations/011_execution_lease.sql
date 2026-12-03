-- Issue #36 Tier0（設計 docs/ph9-execution-lease-fencing-design.md §4.1）:
-- strata_turns の実行 lease / epoch fencing 列と CHECK・partial index。
-- 冪等（再実行可）。既存行は claimed_at ベースで回填する。
ALTER TABLE strata_turns
  ADD COLUMN IF NOT EXISTS lease_epoch BIGINT NOT NULL DEFAULT 1 CHECK (lease_epoch >= 1),
  ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS lease_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS attempt_deadline TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS effect_class TEXT NOT NULL DEFAULT 'external_write'
    CHECK (effect_class IN ('read', 'external_write')),
  ADD COLUMN IF NOT EXISTS reclaim_count INTEGER NOT NULL DEFAULT 0 CHECK (reclaim_count >= 0);

-- 既存行の回填（以後の実行時刻判定は DB 時計の lease_until のみ・INV-5）。
UPDATE strata_turns
   SET lease_until = claimed_at + lease_seconds * INTERVAL '1 second',
       heartbeat_at = claimed_at,
       attempt_deadline = claimed_at + lease_seconds * INTERVAL '1 second',
       effect_class = 'read'
 WHERE lease_until IS NULL;

ALTER TABLE strata_turns DROP CONSTRAINT IF EXISTS strata_turns_state_check;
ALTER TABLE strata_turns ADD CONSTRAINT strata_turns_state_check
  CHECK (state IN ('in_progress', 'completed', 'failed', 'superseded', 'in_doubt', 'abandoned'));

ALTER TABLE strata_turns DROP CONSTRAINT IF EXISTS strata_turns_lease_seconds_check;
ALTER TABLE strata_turns ADD CONSTRAINT strata_turns_lease_seconds_check
  CHECK (lease_seconds > 0 AND lease_seconds <= 3600);

ALTER TABLE strata_turns DROP CONSTRAINT IF EXISTS strata_turns_lease_cols_check;
ALTER TABLE strata_turns ADD CONSTRAINT strata_turns_lease_cols_check
  CHECK (state <> 'in_progress'
         OR (lease_until IS NOT NULL AND attempt_deadline IS NOT NULL AND heartbeat_at IS NOT NULL));

ALTER TABLE strata_turns DROP CONSTRAINT IF EXISTS strata_turns_deadline_check;
ALTER TABLE strata_turns ADD CONSTRAINT strata_turns_deadline_check
  CHECK (lease_until IS NULL OR attempt_deadline IS NULL OR lease_until <= attempt_deadline);

-- lease 過期探索用（sweeper は Tier1。Tier0 では reclaim 候補の境界探索に使う）。
CREATE INDEX IF NOT EXISTS strata_turns_lease_open
  ON strata_turns (lease_until) WHERE state = 'in_progress';
