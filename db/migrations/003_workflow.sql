CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('plan', 'business_requirement', 'development_requirement')),
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS artifact_versions (
  id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL REFERENCES artifacts(id),
  version_number INTEGER NOT NULL CHECK (version_number > 0),
  content JSONB NOT NULL,
  checksum TEXT NOT NULL,
  parent_version_ids TEXT[] NOT NULL DEFAULT '{}',
  author_id TEXT NOT NULL,
  author_type TEXT NOT NULL CHECK (author_type IN ('human', 'mock_ai')),
  status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'rejected', 'superseded', 'upstream_changed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (artifact_id, version_number)
);

CREATE TABLE IF NOT EXISTS artifact_decisions (
  id TEXT PRIMARY KEY,
  artifact_version_id TEXT NOT NULL UNIQUE REFERENCES artifact_versions(id),
  decision TEXT NOT NULL CHECK (decision IN ('approve', 'reject')),
  reason TEXT NOT NULL DEFAULT '',
  actor_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (actor_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS workflow_requests (
  actor_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  result JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (actor_id, idempotency_key)
);

ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_status_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_status_check
  CHECK (status IN ('queued', 'in_progress', 'review_pending', 'blocked', 'changes_requested', 'completed'));
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS requirement_version_id TEXT REFERENCES artifact_versions(id);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS acceptance_criteria TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS assignee_role TEXT CHECK (assignee_role IN ('executive', 'pdm', 'pm', 'engineer', 'reviewer'));
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS blocked_reason TEXT;

CREATE TABLE IF NOT EXISTS task_dependencies (
  task_id TEXT NOT NULL REFERENCES tasks(id),
  depends_on_task_id TEXT NOT NULL REFERENCES tasks(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (task_id, depends_on_task_id),
  CHECK (task_id <> depends_on_task_id)
);

CREATE TABLE IF NOT EXISTS task_reviews (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  requirement_version_id TEXT REFERENCES artifact_versions(id),
  session_id TEXT REFERENCES sessions(id),
  result TEXT NOT NULL CHECK (result IN ('pass', 'fail')),
  evidence TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS artifact_versions_parents ON artifact_versions USING GIN (parent_version_ids);

DROP INDEX IF EXISTS unique_seeded_session_event;
