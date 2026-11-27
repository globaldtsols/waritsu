import { accepted, ApiError, audit, errorResponse, hashPayload, idempotencyKeyOf, idempotent, requireApprover } from '@/server/api';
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
    const result = await withTransaction((client) => idempotent(client, actor.id, key, hashPayload({ op: 'activate_definition', id }), async () => {
      const definition = await client.query('SELECT role, status FROM agent_definition_versions WHERE id = $1', [id]);
      if (!definition.rowCount) throw new ApiError(404, 'Agent definition not found');
      const { role, status } = definition.rows[0];
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`agent-definition-${role}`]);
      if (status === 'active') throw new ApiError(409, 'Agent definition is already active');
      const previous = await client.query(
        `UPDATE agent_definition_versions SET status = 'retired' WHERE role = $1 AND status = 'active' RETURNING id`,
        [role],
      );
      await client.query(`UPDATE agent_definition_versions SET status = 'active' WHERE id = $1`, [id]);
      await audit(client, actor, 'agent_definition_activated', id, { role, previousId: previous.rows[0]?.id ?? null });
      return { id, role, previousId: (previous.rows[0]?.id as string | undefined) ?? null };
    }));
    return accepted(result);
  } catch (error) {
    return errorResponse(error, 'Activation failed');
  }
}
