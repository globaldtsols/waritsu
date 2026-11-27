import { randomUUID } from 'node:crypto';
import { taskReviewSchema } from '@/contracts/workflow';
import { accepted, ApiError, audit, errorResponse, hashPayload, idempotencyKeyOf, idempotent, parseBody, requireApprover } from '@/server/api';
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
    const body = await parseBody(request, taskReviewSchema);
    const result = await withTransaction((client) => idempotent(client, actor.id, key, hashPayload({ op: 'task_review', id, body }), async () => {
      const task = await client.query('SELECT status, requirement_version_id FROM tasks WHERE id = $1 FOR UPDATE', [id]);
      if (!task.rowCount) throw new ApiError(404, 'Task not found');
      if (task.rows[0].status !== 'review_pending') throw new ApiError(409, 'Task is not waiting for review');
      const active = await client.query('SELECT 1 FROM sessions WHERE task_id = $1 AND released_at IS NULL LIMIT 1', [id]);
      if (active.rowCount) throw new ApiError(409, 'Task still has an unreleased session');
      const session = await client.query(
        'SELECT id FROM sessions WHERE task_id = $1 ORDER BY started_at DESC LIMIT 1',
        [id],
      );
      const status = body.result === 'pass' ? 'completed' : 'changes_requested';
      await client.query(
        `INSERT INTO task_reviews (id, task_id, requirement_version_id, session_id, result, evidence, actor_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [randomUUID(), id, task.rows[0].requirement_version_id, session.rows[0]?.id ?? null, body.result, body.evidence, actor.id],
      );
      await client.query('UPDATE tasks SET status = $2, updated_at = NOW() WHERE id = $1', [id, status]);
      await audit(client, actor, 'task_reviewed', id, { result: body.result, status });
      return { taskId: id, status };
    }));
    return accepted(result);
  } catch (error) {
    return errorResponse(error, 'Task review failed');
  }
}
