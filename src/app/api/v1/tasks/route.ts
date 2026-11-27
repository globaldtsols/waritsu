import { randomUUID } from 'node:crypto';
import { taskCreateSchema } from '@/contracts/workflow';
import { accepted, ApiError, audit, errorResponse, hashPayload, idempotencyKeyOf, idempotent, parseBody } from '@/server/api';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';
import { lockApprovedVersion } from '@/server/workflow';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const actor = getLocalActor(request);
    await ensureDatabase();
    const key = idempotencyKeyOf(request);
    const body = await parseBody(request, taskCreateSchema);
    const result = await withTransaction((client) => idempotent(client, actor.id, key, hashPayload({ op: 'task_create', body }), async () => {
      await lockApprovedVersion(client, body.requirementVersionId, 'development_requirement');
      const dependencies = [...new Set(body.dependsOn)];
      if (dependencies.length) {
        const found = await client.query('SELECT COUNT(*)::int AS count FROM tasks WHERE id = ANY($1::text[])', [dependencies]);
        if (found.rows[0].count !== dependencies.length) throw new ApiError(422, 'Unknown dependency task');
      }
      const taskId = `task-${randomUUID()}`;
      await client.query(
        `INSERT INTO tasks (id, title, status, priority, requirement_version_id, acceptance_criteria, assignee_role)
         VALUES ($1, $2, 'queued', $3, $4, $5, $6)`,
        [taskId, body.title, body.priority, body.requirementVersionId, body.acceptanceCriteria, body.assigneeRole],
      );
      for (const dependency of dependencies) {
        await client.query('INSERT INTO task_dependencies (task_id, depends_on_task_id) VALUES ($1, $2)', [taskId, dependency]);
      }
      await audit(client, actor, 'task_created', taskId, { requirementVersionId: body.requirementVersionId, dependsOn: dependencies });
      return { taskId };
    }));
    return accepted(result);
  } catch (error) {
    return errorResponse(error, 'Task creation failed');
  }
}
