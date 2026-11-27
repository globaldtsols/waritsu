CREATE TABLE IF NOT EXISTS agent_slots (
  slot_number SMALLINT PRIMARY KEY CHECK (slot_number BETWEEN 1 AND 5),
  role TEXT NOT NULL CHECK (role IN ('executive', 'pdm', 'pm', 'engineer', 'reviewer')),
  label TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  provider TEXT NOT NULL DEFAULT 'mock',
  mode TEXT NOT NULL DEFAULT 'mock' CHECK (mode IN ('mock', 'manual', 'live')),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'in_progress', 'review_pending', 'blocked', 'completed')),
  priority TEXT NOT NULL,
  assignee_slot SMALLINT REFERENCES agent_slots(slot_number),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  slot_number SMALLINT NOT NULL REFERENCES agent_slots(slot_number),
  task_id TEXT REFERENCES tasks(id),
  state TEXT NOT NULL CHECK (state IN ('queued', 'starting', 'running', 'waiting_input', 'waiting_approval', 'blocked', 'suspended', 'completed', 'failed', 'cancel_requested', 'cancelled', 'unknown')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_response_at TIMESTAMPTZ,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  termination_evidence TEXT,
  released_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS slot_reservations (
  id BIGSERIAL PRIMARY KEY,
  slot_number SMALLINT NOT NULL REFERENCES agent_slots(slot_number),
  session_id TEXT NOT NULL UNIQUE REFERENCES sessions(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  released_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS one_unreleased_session_per_slot
  ON slot_reservations(slot_number) WHERE released_at IS NULL;

CREATE TABLE IF NOT EXISTS interaction_requests (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  kind TEXT NOT NULL CHECK (kind IN ('question', 'permission', 'budget')),
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  state TEXT NOT NULL CHECK (state IN ('open', 'responding', 'resolved', 'expired', 'cancelled', 'stale')),
  version INTEGER NOT NULL DEFAULT 1,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS commands (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  interaction_id TEXT REFERENCES interaction_requests(id),
  task_id TEXT REFERENCES tasks(id),
  request_version INTEGER NOT NULL DEFAULT 0,
  command_type TEXT NOT NULL CHECK (command_type IN ('answer_question', 'permission_decision', 'budget_decision', 'start_task', 'complete_session')),
  payload JSONB NOT NULL,
  payload_hash TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending', 'accepted', 'delivered_observed', 'failed', 'outcome_unknown')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (actor_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS outbox (
  id BIGSERIAL PRIMARY KEY,
  command_id TEXT NOT NULL UNIQUE REFERENCES commands(id),
  status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'completed')) DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS session_events (
  id BIGSERIAL PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  event_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'mock' CHECK (source IN ('mock', 'manual', 'automatic')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_events (
  id BIGSERIAL PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS session_events_timeline ON session_events(session_id, created_at, id);
-- #16: unique_seeded_session_event は 003_workflow.sql で撤去済み。同一 summary の再発生を
-- 23505 で弾くだけで障害になるため、新規DBでも作らない（ここで再作成すると既存DBと乖離する）。
CREATE INDEX IF NOT EXISTS open_interactions ON interaction_requests(state, expires_at);
CREATE INDEX IF NOT EXISTS outbox_pending ON outbox(status, created_at);
