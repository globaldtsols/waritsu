-- #61 (HR13): Human Approval の revoked 遷移・照会。
-- interaction_requests は v1.3 確定の 7 状態（open/responding/resolved/expired/cancelled/stale/revoked）に拡張。
-- tool_approvals には取消事実（revoked_at/revoked_by/revoke_reason）を全設定または全未設定で保持する。
-- 既存行は revoked_* が NULL のままなので影響しない。

ALTER TABLE interaction_requests DROP CONSTRAINT IF EXISTS interaction_requests_state_check;
ALTER TABLE interaction_requests ADD CONSTRAINT interaction_requests_state_check
  CHECK (state IN ('open', 'responding', 'resolved', 'expired', 'cancelled', 'stale', 'revoked'));

ALTER TABLE tool_approvals
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoked_by TEXT,
  ADD COLUMN IF NOT EXISTS revoke_reason TEXT;

ALTER TABLE tool_approvals DROP CONSTRAINT IF EXISTS tool_approvals_revocation_all_or_nothing;
ALTER TABLE tool_approvals ADD CONSTRAINT tool_approvals_revocation_all_or_nothing CHECK (
  (revoked_at IS NULL AND revoked_by IS NULL AND revoke_reason IS NULL)
  OR
  (revoked_at IS NOT NULL AND revoked_by IS NOT NULL AND revoke_reason IS NOT NULL AND revoke_reason <> '')
);

CREATE INDEX IF NOT EXISTS tool_approvals_revocable
  ON tool_approvals(tool_call_id)
  WHERE decision = 'allow' AND consumed_at IS NULL AND revoked_at IS NULL;
