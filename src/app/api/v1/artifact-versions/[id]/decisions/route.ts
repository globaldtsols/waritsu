import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { artifactDecisionSchema } from '@/contracts/workflow';
import { lockArtifactWorkflow } from '@/server/workflow';
import { ApiError, audit, errorResponse, hashPayload, idempotencyKeyOf, parseBody, requireApprover } from '@/server/api';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';

export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    await ensureDatabase();
    const { id } = await context.params;
    const key = idempotencyKeyOf(request);
    const body = await parseBody(request, artifactDecisionSchema);
    const payloadHash = hashPayload({ id, body });
    const result = await withTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`idempotency:${actor.id}:${key}`]);
      await lockArtifactWorkflow(client);
      const prior = await client.query(
        'SELECT artifact_version_id, decision, payload_hash FROM artifact_decisions WHERE actor_id = $1 AND idempotency_key = $2',
        [actor.id, key],
      );
      if (prior.rowCount) {
        if (prior.rows[0].payload_hash !== payloadHash) throw new ApiError(409, 'Idempotency-Key was already used with another payload');
        return { versionId: id, status: prior.rows[0].decision === 'approve' ? 'approved' : 'rejected', replayed: true };
      }
      const version = await client.query(
        `SELECT v.id, v.artifact_id, v.status, v.version_number, v.parent_version_ids,
           (SELECT MAX(version_number) FROM artifact_versions WHERE artifact_id = v.artifact_id) AS latest
         FROM artifact_versions v WHERE v.id = $1 FOR UPDATE`,
        [id],
      );
      if (!version.rowCount) throw new ApiError(404, 'Artifact version not found');
      const current = version.rows[0];
      if (current.status !== 'draft' || Number(current.latest) !== Number(current.version_number)) {
        throw new ApiError(409, 'Only the latest draft version can be decided');
      }
      if (body.decision === 'approve') {
        const parents = await client.query(
          `SELECT COUNT(*)::int AS unapproved FROM artifact_versions WHERE id = ANY($1::text[]) AND status <> 'approved'`,
          [current.parent_version_ids],
        );
        if (parents.rows[0].unapproved > 0) throw new ApiError(409, 'Upstream artifact versions must be approved first');
      }
      const status = body.decision === 'approve' ? 'approved' : 'rejected';
      await client.query('UPDATE artifact_versions SET status = $2 WHERE id = $1', [id, status]);
      await client.query(
        `INSERT INTO artifact_decisions (id, artifact_version_id, decision, reason, actor_id, idempotency_key, payload_hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [randomUUID(), id, body.decision, body.reason, actor.id, key, payloadHash],
      );
      await audit(client, actor, 'artifact_version_decided', id, { decision: body.decision, artifactId: current.artifact_id, versionNumber: current.version_number });
      return { versionId: id, status, replayed: false };
    });
    return NextResponse.json(result, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    return errorResponse(error, 'Artifact decision failed');
  }
}
