import { toolCallProposalSchema } from '@/contracts/workflow';
import { proposeToolCallLocked } from '@/domain/tool-proposal';
import { accepted, errorResponse, hashPayload, idempotencyKeyOf, idempotent, parseBody } from '@/server/api';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';

export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = getLocalActor(request);
    await ensureDatabase();
    const { id } = await context.params;
    const key = idempotencyKeyOf(request);
    const body = await parseBody(request, toolCallProposalSchema);
    const result = await withTransaction((client) => idempotent(client, actor.id, key, hashPayload({ op: 'tool_call', id, body }), async () => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [id]);
      return proposeToolCallLocked(client, id, body, { subjectLabel: 'モックAI', requestedBy: actor.id });
    }));
    if ('rejected' in result) return Response.json({ error: 'Tool call limit reached' }, { status: 409 });
    return accepted(result);
  } catch (error) {
    return errorResponse(error, 'Tool call proposal failed');
  }
}
