CREATE TABLE IF NOT EXISTS manual_handoffs (
  session_id TEXT PRIMARY KEY REFERENCES sessions(id),
  draft_text TEXT NOT NULL,
  saved_at TIMESTAMPTZ NOT NULL,
  copied_at TIMESTAMPTZ,
  reported_applied_at TIMESTAMPTZ,
  reporter_id TEXT,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS manual_handoff_actions (
  id BIGSERIAL PRIMARY KEY,
  actor_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  action TEXT NOT NULL CHECK (action IN ('save', 'copy', 'report_applied')),
  result_version INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (actor_id, idempotency_key)
);
