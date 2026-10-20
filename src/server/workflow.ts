import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { artifactContentSchema, type ArtifactContent } from '@/contracts/workflow';
import { contentChecksum } from '@/domain/action-digest';
import { ApiError, audit } from './api';
import type { LocalActor } from './auth';

type ArtifactKind = 'plan' | 'business_requirement' | 'development_requirement';
type Author = { id: string; type: 'human' | 'mock_ai' };

export async function lockArtifactWorkflow(client: PoolClient) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('artifact-workflow', 0))");
}

export async function createArtifact(client: PoolClient, kind: ArtifactKind, title: string, content: ArtifactContent, parentVersionIds: string[], author: Author) {
  const artifactId = `artifact-${randomUUID()}`;
  await client.query('INSERT INTO artifacts (id, kind, title) VALUES ($1, $2, $3)', [artifactId, kind, title]);
  const versionId = await insertVersion(client, artifactId, 1, content, parentVersionIds, author);
  return { artifactId, versionId };
}

export async function insertVersion(client: PoolClient, artifactId: string, versionNumber: number, content: ArtifactContent, parentVersionIds: string[], author: Author) {
  if (!artifactContentSchema.safeParse(content).success) throw new ApiError(422, 'Generated content exceeds artifact limits');
  const versionId = `artver-${randomUUID()}`;
  await client.query(
    `INSERT INTO artifact_versions (id, artifact_id, version_number, content, checksum, parent_version_ids, author_id, author_type, status)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6::text[], $7, $8, 'draft')`,
    [versionId, artifactId, versionNumber, JSON.stringify(content), contentChecksum(content), parentVersionIds, author.id, author.type],
  );
  return versionId;
}

export async function lockApprovedVersion(client: PoolClient, versionId: string, kind: ArtifactKind) {
  const version = await client.query(
    `SELECT v.id, v.status, v.content, a.kind, a.title, a.id AS artifact_id
     FROM artifact_versions v JOIN artifacts a ON a.id = v.artifact_id WHERE v.id = $1 FOR NO KEY UPDATE OF v`,
    [versionId],
  );
  if (!version.rowCount) throw new ApiError(404, 'Artifact version not found');
  if (version.rows[0].kind !== kind) throw new ApiError(422, `Artifact version must be ${kind}`);
  if (version.rows[0].status !== 'approved') throw new ApiError(409, 'Artifact version is not approved');
  return version.rows[0] as { id: string; content: ArtifactContent; title: string; artifact_id: string };
}

export async function propagateUpstreamChange(client: PoolClient, actor: LocalActor, artifactId: string, newVersionId: string) {
  const previous = await client.query<{ id: string }>(
    'SELECT id FROM artifact_versions WHERE artifact_id = $1 AND id <> $2',
    [artifactId, newVersionId],
  );
  const previousIds = previous.rows.map((row) => row.id);
  await client.query(
    `UPDATE artifact_versions SET status = 'superseded' WHERE id = ANY($1::text[]) AND status IN ('draft', 'approved')`,
    [previousIds],
  );
  const downstream = await client.query<{ id: string }>(`
    WITH RECURSIVE affected(id) AS (
      SELECT v.id FROM artifact_versions v WHERE v.parent_version_ids && $1::text[]
      UNION
      SELECT v.id FROM artifact_versions v JOIN affected a ON a.id = ANY(v.parent_version_ids)
    )
    UPDATE artifact_versions SET status = 'upstream_changed'
    WHERE id IN (SELECT id FROM affected) AND status IN ('draft', 'approved')
    RETURNING id
  `, [previousIds]);
  const changedIds = [...previousIds, ...downstream.rows.map((row) => row.id)];
  const blocked = await client.query<{ id: string }>(
    `UPDATE tasks SET status = 'blocked', blocked_reason = 'upstream_changed', updated_at = NOW()
     WHERE requirement_version_id = ANY($1::text[]) AND status <> 'completed'
     RETURNING id`,
    [changedIds],
  );
  const blockedTaskIds = blocked.rows.map((row) => row.id);
  await client.query(
    `INSERT INTO session_events (session_id, event_type, summary)
     SELECT id, 'upstream_changed', '上流成果物の版が変更されました。Taskをブロックし、成果物の採用を保留します'
     FROM sessions WHERE task_id = ANY($1::text[]) AND released_at IS NULL`,
    [blockedTaskIds],
  );
  await audit(client, actor, 'artifact_upstream_changed', artifactId, {
    newVersionId, supersededVersionIds: previousIds, downstreamVersionIds: downstream.rows.map((row) => row.id), blockedTaskIds,
  });
  return { blockedTaskIds, downstreamVersionIds: downstream.rows.map((row) => row.id) };
}
