import { createHash, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { AuthenticationError, getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';

export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = getLocalActor();
    await ensureDatabase();
    const { id: sessionId } = await context.params;
    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim();
    if (!idempotencyKey || idempotencyKey.length > 120) {
      return NextResponse.json({ error: 'Idempotency-Key is required' }, { status: 422 });
    }
    const payloadHash = createHash('sha256').update(JSON.stringify({ sessionId })).digest('hex');

    const result = await withTransaction(async (client) => {
      const prior = await client.query(
        'SELECT id, payload_hash FROM commands WHERE actor_id = $1 AND idempotency_key = $2',
        [actor.id, idempotencyKey],
      );
      if (prior.rowCount) {
        if (prior.rows[0].payload_hash !== payloadHash) return { conflict: true as const };
        return { commandId: prior.rows[0].id as string, replayed: true as const };
      }

      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [sessionId]);
      const current = await client.query(
        `SELECT se.state, se.released_at, sr.released_at AS reservation_released, se.task_id
         FROM sessions se LEFT JOIN slot_reservations sr ON sr.session_id = se.id
         WHERE se.id = $1 FOR UPDATE OF se`,
        [sessionId],
      );
      if (!current.rowCount) return { missing: true as const };
      if (current.rows[0].released_at || current.rows[0].reservation_released) return { completed: true as const };
      if (current.rows[0].state === 'cancel_requested') return { pending: true as const };
      const unresolvedTool = await client.query(
        "SELECT 1 FROM tool_calls WHERE session_id = $1 AND state = 'outcome_unknown' LIMIT 1",
        [sessionId],
      );
      if (unresolvedTool.rowCount) return { unreconciled: true as const };

      const commandId = randomUUID();
      await client.query(
        `UPDATE sessions SET state = 'cancel_requested', version = version + 1 WHERE id = $1`,
        [sessionId],
      );
      await client.query(
        `INSERT INTO commands (id, session_id, task_id, command_type, payload, payload_hash, idempotency_key, actor_id, state)
         VALUES ($1, $2, $3, 'complete_session', '{"source":"mock_ui"}'::jsonb, $4, $5, $6, 'pending')`,
        [commandId, sessionId, current.rows[0].task_id, payloadHash, idempotencyKey, actor.id],
      );
      await client.query('INSERT INTO outbox (command_id) VALUES ($1)', [commandId]);
      await client.query(
        `UPDATE interaction_requests SET state = 'cancelled', version = version + 1
         WHERE session_id = $1 AND state = 'open'`,
        [sessionId],
      );
      await client.query(
        `UPDATE tool_calls SET state = 'rejected', result = '{"reason":"session_completion_requested"}'::jsonb, updated_at = NOW()
         WHERE session_id = $1 AND state = 'approval_pending'`,
        [sessionId],
      );
      await client.query(
        `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
         VALUES ($1, $2, 'mock_session_completion_requested', $3, $4::jsonb)`,
        [actor.id, actor.role, sessionId, JSON.stringify({ commandId })],
      );
      await client.query(
        `INSERT INTO session_events (session_id, event_type, summary)
         VALUES ($1, 'completion_requested', 'モック終了の照合を開始。確認完了まで枠を保持')`,
        [sessionId],
      );
      return { commandId, replayed: false as const };
    });

    if ('conflict' in result) return NextResponse.json({ error: 'Idempotency-Key was already used with another payload' }, { status: 409 });
    if ('missing' in result) return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    if ('completed' in result) return NextResponse.json({ error: 'Session is already released' }, { status: 409 });
    if ('unreconciled' in result) return NextResponse.json({ error: 'Reconcile tool calls with unknown outcomes before completing the session' }, { status: 409 });
    if ('pending' in result) return NextResponse.json({ error: 'Session completion is already being verified' }, { status: 409 });
    return NextResponse.json({ ...result, state: 'cancel_requested' }, { status: result.replayed ? 200 : 202 });
  } catch (error) {
    const status = error instanceof AuthenticationError ? 401 : 503;
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Session completion failed' }, { status });
  }
}
