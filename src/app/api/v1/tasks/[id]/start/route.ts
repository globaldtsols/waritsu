import { createHash, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { AuthenticationError, getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';

export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = getLocalActor();
    await ensureDatabase();
    const { id: taskId } = await context.params;
    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim();
    if (!idempotencyKey || idempotencyKey.length > 120) {
      return NextResponse.json({ error: 'Idempotency-Key is required' }, { status: 422 });
    }
    const payloadHash = createHash('sha256').update(JSON.stringify({ taskId })).digest('hex');

    const result = await withTransaction(async (client) => {
      const prior = await client.query(
        'SELECT id, payload_hash FROM commands WHERE actor_id = $1 AND idempotency_key = $2',
        [actor.id, idempotencyKey],
      );
      if (prior.rowCount) {
        if (prior.rows[0].payload_hash !== payloadHash) return { conflict: true as const };
        return { commandId: prior.rows[0].id as string, replayed: true as const };
      }

      const task = await client.query('SELECT id, status FROM tasks WHERE id = $1 FOR UPDATE', [taskId]);
      if (!task.rowCount) return { missing: true as const };
      if (task.rows[0].status !== 'queued') return { notQueued: true as const };

      const slot = await client.query(`
        SELECT s.slot_number FROM agent_slots s
        WHERE s.enabled AND NOT EXISTS (
          SELECT 1 FROM slot_reservations r
          WHERE r.slot_number = s.slot_number AND r.released_at IS NULL
        )
        ORDER BY s.slot_number
        LIMIT 1
        FOR UPDATE OF s SKIP LOCKED
      `);
      if (!slot.rowCount) {
        await client.query(
          `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
           VALUES ($1, $2, 'task_kept_queued', $3, '{"reason":"no_free_slot"}'::jsonb)`,
          [actor.id, actor.role, taskId],
        );
        return { queued: true as const };
      }

      const slotNumber = Number(slot.rows[0].slot_number);
      const sessionId = randomUUID();
      const commandId = randomUUID();
      await client.query(
        `INSERT INTO sessions (id, slot_number, task_id, state) VALUES ($1, $2, $3, 'starting')`,
        [sessionId, slotNumber, taskId],
      );
      await client.query('INSERT INTO slot_reservations (slot_number, session_id) VALUES ($1, $2)', [slotNumber, sessionId]);
      await client.query(
        `UPDATE tasks SET status = 'in_progress', assignee_slot = $2, updated_at = NOW() WHERE id = $1 AND status = 'queued'`,
        [taskId, slotNumber],
      );
      await client.query(
        `INSERT INTO commands (id, session_id, task_id, command_type, payload, payload_hash, idempotency_key, actor_id, state)
         VALUES ($1, $2, $3, 'start_task', '{}'::jsonb, $4, $5, $6, 'pending')`,
        [commandId, sessionId, taskId, payloadHash, idempotencyKey, actor.id],
      );
      await client.query('INSERT INTO outbox (command_id) VALUES ($1)', [commandId]);
      await client.query(
        `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
         VALUES ($1, $2, 'mock_task_start_requested', $3, $4::jsonb)`,
        [actor.id, actor.role, taskId, JSON.stringify({ sessionId, slotNumber, commandId })],
      );
      return { commandId, sessionId, slotNumber, replayed: false as const };
    });

    if ('conflict' in result) return NextResponse.json({ error: 'Idempotency-Key was already used with another payload' }, { status: 409 });
    if ('missing' in result) return NextResponse.json({ error: 'Task not found' }, { status: 404 });
    if ('notQueued' in result) return NextResponse.json({ error: 'Task is not queued' }, { status: 409 });
    if ('queued' in result) return NextResponse.json({ state: 'queued', reason: 'no_free_slot' }, { status: 202 });
    return NextResponse.json({ ...result, state: 'starting' }, { status: result.replayed ? 200 : 202 });
  } catch (error) {
    const status = error instanceof AuthenticationError ? 401 : 503;
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Task start failed' }, { status });
  }
}
