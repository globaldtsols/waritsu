import { randomUUID } from 'node:crypto';
import { deriveSchema } from '@/contracts/workflow';
import { accepted, ApiError, audit, errorResponse, hashPayload, idempotencyKeyOf, idempotent, parseBody } from '@/server/api';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';
import { createArtifact, lockApprovedVersion, lockArtifactWorkflow } from '@/server/workflow';

export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = getLocalActor(request);
    await ensureDatabase();
    const { id } = await context.params;
    const key = idempotencyKeyOf(request);
    const body = await parseBody(request, deriveSchema);
    const result = await withTransaction((client) => idempotent(client, actor.id, key, hashPayload({ op: 'derive', id, body }), async () => {
      await lockArtifactWorkflow(client);
      if (body.target === 'development_requirement') {
        const source = await lockApprovedVersion(client, id, 'business_requirement');
        const existing = await client.query(
          `SELECT 1 FROM artifact_versions v JOIN artifacts a ON a.id = v.artifact_id
           WHERE a.kind = 'development_requirement' AND $1 = ANY(v.parent_version_ids)`,
          [id],
        );
        if (existing.rowCount) throw new ApiError(409, 'A development requirement already exists for this version');
        const created = await createArtifact(client, 'development_requirement', source.title.replace(/^業務要求/, '開発要件'), {
          summary: `REQ-1: ${source.content.summary.replace(/^BR-1: /, '')}`,
          items: ['REQ-1 受入条件: 主要操作が画面とAPIで完了する', 'REQ-2 受入条件: 外部副作用のある操作は承認後だけ実行される', '非機能: 実サービスへ接続しない（デモ）'],
          assumptions: ['デモ: PdMモックによる定型草案'],
        }, [id], { id: 'mock-pdm', type: 'mock_ai' });
        await audit(client, actor, 'development_requirement_drafted', created.artifactId, { sourceVersionId: id, versionId: created.versionId });
        return { target: body.target, versionId: created.versionId };
      }

      const source = await lockApprovedVersion(client, id, 'development_requirement');
      const existing = await client.query('SELECT 1 FROM tasks WHERE requirement_version_id = $1', [id]);
      if (existing.rowCount) throw new ApiError(409, 'Tasks already exist for this requirement version');
      const implementationId = `task-${randomUUID()}`;
      const verificationId = `task-${randomUUID()}`;
      const subject = source.content.summary.replace(/^REQ-1: /, '').slice(0, 60);
      await client.query(
        `INSERT INTO tasks (id, title, status, priority, requirement_version_id, acceptance_criteria, assignee_role)
         VALUES ($1, $2, 'queued', '高', $5, $6, 'engineer'), ($3, $4, 'queued', '中', $5, $7, 'reviewer')`,
        [implementationId, `実装: ${subject}`, verificationId, `検証: ${subject}`, id,
          source.content.items.join('\n'), '実装Taskの成果物がREQ-1/REQ-2の受入条件を満たすことを確認する'],
      );
      await client.query('INSERT INTO task_dependencies (task_id, depends_on_task_id) VALUES ($1, $2)', [verificationId, implementationId]);
      await audit(client, actor, 'tasks_planned', id, { taskIds: [implementationId, verificationId], planner: 'mock-pm' });
      return { target: body.target, taskIds: [implementationId, verificationId] };
    }));
    return accepted(result);
  } catch (error) {
    return errorResponse(error, 'Derivation failed');
  }
}
