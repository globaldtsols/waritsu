import { taskDependencySchema } from '@/contracts/workflow';
import { wouldCreateCycle } from '@/domain/task-graph';
import { accepted, ApiError, audit, errorResponse, hashPayload, idempotencyKeyOf, idempotent, parseBody } from '@/server/api';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';

export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = getLocalActor(request);
    await ensureDatabase();
    const { id } = await context.params;
    const key = idempotencyKeyOf(request);
    const body = await parseBody(request, taskDependencySchema);
    const result = await withTransaction((client) => idempotent(client, actor.id, key, hashPayload({ op: 'task_dependency', id, body }), async () => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('task-graph', 0))");
      const tasks = await client.query('SELECT id, status FROM tasks WHERE id = ANY($1::text[]) ORDER BY id FOR UPDATE', [[id, body.dependsOnTaskId]]);
      const task = tasks.rows.find((row) => row.id === id);
      if (!task || !tasks.rows.some((row) => row.id === body.dependsOnTaskId)) throw new ApiError(404, 'Task not found');
      if (!['queued', 'blocked', 'changes_requested'].includes(task.status)) throw new ApiError(409, 'Dependencies can only change before a task starts');
      const edges = await client.query('SELECT task_id, depends_on_task_id FROM task_dependencies');
      const graph = edges.rows.map((row) => ({ taskId: row.task_id as string, dependsOnTaskId: row.depends_on_task_id as string }));
      if (wouldCreateCycle(graph, id, body.dependsOnTaskId)) throw new ApiError(409, 'Dependency would create a cycle');
      await client.query(
        'INSERT INTO task_dependencies (task_id, depends_on_task_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [id, body.dependsOnTaskId],
      );
      await audit(client, actor, 'task_dependency_added', id, { dependsOnTaskId: body.dependsOnTaskId });
      return { taskId: id, dependsOnTaskId: body.dependsOnTaskId };
    }));
    return accepted(result);
  } catch (error) {
    return errorResponse(error, 'Dependency update failed');
  }
}
