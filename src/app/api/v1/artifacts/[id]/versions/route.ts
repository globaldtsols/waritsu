import { artifactVersionSchema } from '@/contracts/workflow';
import { accepted, ApiError, audit, errorResponse, hashPayload, idempotencyKeyOf, idempotent, parseBody } from '@/server/api';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';
import { insertVersion, lockArtifactWorkflow, propagateUpstreamChange } from '@/server/workflow';

export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = getLocalActor(request);
    await ensureDatabase();
    const { id } = await context.params;
    const key = idempotencyKeyOf(request);
    const body = await parseBody(request, artifactVersionSchema);
    const result = await withTransaction((client) => idempotent(client, actor.id, key, hashPayload({ op: 'artifact_version', id, body }), async () => {
      await lockArtifactWorkflow(client);
      const artifact = await client.query('SELECT id FROM artifacts WHERE id = $1 FOR UPDATE', [id]);
      if (!artifact.rowCount) throw new ApiError(404, 'Artifact not found');
      const latest = await client.query(
        'SELECT version_number, parent_version_ids FROM artifact_versions WHERE artifact_id = $1 ORDER BY version_number DESC LIMIT 1',
        [id],
      );
      if (Number(latest.rows[0].version_number) !== body.expectedLatestVersion) throw new ApiError(409, 'Artifact changed; refresh before adding a version');
      const parents = await client.query<{ id: string }>(`
        SELECT DISTINCT ON (latest.artifact_id) latest.id
        FROM artifact_versions parent
        JOIN artifact_versions latest ON latest.artifact_id = parent.artifact_id
        WHERE parent.id = ANY($1::text[])
        ORDER BY latest.artifact_id, latest.version_number DESC
      `, [latest.rows[0].parent_version_ids]);
      const versionNumber = body.expectedLatestVersion + 1;
      const versionId = await insertVersion(client, id, versionNumber, body.content, parents.rows.map((row) => row.id), { id: actor.id, type: 'human' });
      const impact = await propagateUpstreamChange(client, actor, id, versionId);
      await audit(client, actor, 'artifact_version_added', id, { versionId, versionNumber });
      return { versionId, versionNumber, ...impact };
    }));
    return accepted(result);
  } catch (error) {
    return errorResponse(error, 'Artifact version failed');
  }
}
