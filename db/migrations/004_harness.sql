CREATE TABLE IF NOT EXISTS agent_definition_versions (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('executive', 'pdm', 'pm', 'engineer', 'reviewer')),
  version_number INTEGER NOT NULL CHECK (version_number > 0),
  instructions TEXT NOT NULL,
  model TEXT NOT NULL,
  allowed_tools TEXT[] NOT NULL DEFAULT '{}',
  max_tool_calls INTEGER NOT NULL CHECK (max_tool_calls BETWEEN 0 AND 20),
  status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'retired')),
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (role, version_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS one_active_definition_per_role
  ON agent_definition_versions(role) WHERE status = 'active';

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS agent_definition_version_id TEXT REFERENCES agent_definition_versions(id);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS input_artifact_version_id TEXT REFERENCES artifact_versions(id);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS model TEXT;

CREATE TABLE IF NOT EXISTS tool_definitions (
  name TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  side_effect TEXT NOT NULL CHECK (side_effect IN ('read', 'external_write')),
  requires_approval BOOLEAN NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS tool_calls (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  tool_name TEXT NOT NULL REFERENCES tool_definitions(name),
  arguments JSONB NOT NULL,
  action_digest TEXT NOT NULL,
  interaction_id TEXT UNIQUE REFERENCES interaction_requests(id),
  fault_injection TEXT NOT NULL DEFAULT 'none' CHECK (fault_injection IN ('none', 'outcome_unknown')),
  state TEXT NOT NULL CHECK (state IN ('approval_pending', 'rejected', 'succeeded', 'failed', 'outcome_unknown', 'not_applied')),
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tool_approvals (
  id TEXT PRIMARY KEY,
  tool_call_id TEXT NOT NULL UNIQUE REFERENCES tool_calls(id),
  interaction_id TEXT NOT NULL REFERENCES interaction_requests(id),
  action_digest TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('allow', 'deny')),
  human_actor_id TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mock_tickets (
  ticket_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  applied_by_tool_call TEXT UNIQUE REFERENCES tool_calls(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS tool_calls_session ON tool_calls(session_id, created_at);
