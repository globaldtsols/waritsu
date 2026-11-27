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
    const result = await withTransaction((client) => idempotent(client, actor.id, key, hashPayload({ op: 'reconcile', id }), async () => {
      const toolCall = await client.query('SELECT session_id, state FROM tool_calls WHERE id = $1 FOR UPDATE', [id]);
      if (!toolCall.rowCount) throw new ApiError(404, 'Tool call not found');
      if (toolCall.rows[0].state !== 'outcome_unknown') throw new ApiError(409, 'Tool call outcome is already known');
      const sessionId = toolCall.rows[0].session_id as string;
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [sessionId]);
      const observed = await client.query('SELECT ticket_id, status, applied_at FROM mock_ticket_applications WHERE tool_call_id = $1', [id]);
      const state = observed.rowCount ? 'succeeded' : 'not_applied';
      await client.query(
        `UPDATE tool_calls SET state = $2, result = COALESCE(result, '{}'::jsonb) || $3::jsonb, updated_at = NOW() WHERE id = $1`,
        [id, state, JSON.stringify({ reconciledBy: actor.id, observed: observed.rows[0] ?? null })],
      );
      await client.query(
        `UPDATE sessions SET state = 'running', last_synced_at = NOW(), version = version + 1
         WHERE id = $1 AND state = 'unknown' AND released_at IS NULL`,
        [sessionId],
      );
      await client.query(
        `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'reconciled', $2)`,
        [sessionId, state === 'succeeded' ? '照合の結果、模擬チケットへの反映を確認。再送せず作業を再開' : '照合の結果、未反映を確認。自動再送せず、新しい提案と承認が必要'],
      );
      await audit(client, actor, 'tool_call_reconciled', id, { state, sessionId });
      return { toolCallId: id, state };
    }));
    return accepted(result);
  } catch (error) {
    return errorResponse(error, 'Reconciliation failed');
  }
}
