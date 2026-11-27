import { executiveMessageSchema } from '@/contracts/workflow';
import { accepted, audit, errorResponse, hashPayload, idempotencyKeyOf, idempotent, parseBody } from '@/server/api';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';
import { createArtifact } from '@/server/workflow';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const actor = getLocalActor(request);
    await ensureDatabase();
    const key = idempotencyKeyOf(request);
    const body = await parseBody(request, executiveMessageSchema);
    const result = await withTransaction((client) => idempotent(client, actor.id, key, hashPayload({ op: 'executive_message', body }), async () => {
      const author = { id: 'mock-executive', type: 'mock_ai' as const };
      const constraints = body.constraints ? [body.constraints] : [];
      const plan = await createArtifact(client, 'plan', `企画: ${body.goal.slice(0, 60)}`, {
        summary: body.goal,
        items: ['目的: 入力された目標を達成する', '対象外: 実サービス接続・課金・本番公開', ...constraints.map((value) => `制約: ${value}`)],
        assumptions: ['デモ: 執行役モックによる定型草案。出典・調査は未実施'],
      }, [], author);
      const requirement = await createArtifact(client, 'business_requirement', `業務要求: ${body.goal.slice(0, 60)}`, {
        summary: `BR-1: ${body.goal}`,
        items: ['BR-1: 目的を満たす業務フローを提供する', 'BR-2: 外部副作用のある操作は人間が承認する', ...constraints.map((value) => `制約: ${value}`)],
        assumptions: ['デモ: 優先順位と未解決事項は人間の承認時に確認する'],
      }, [plan.versionId], author);
      await client.query(
        `INSERT INTO session_events (session_id, event_type, summary)
         SELECT se.id, 'draft_created', '企画・業務要求の草案を保存。人間の承認待ち'
         FROM sessions se WHERE se.slot_number = 1 AND se.released_at IS NULL`,
      );
      await audit(client, actor, 'executive_draft_created', plan.artifactId, { planVersionId: plan.versionId, businessRequirementVersionId: requirement.versionId });
      return { planVersionId: plan.versionId, businessRequirementVersionId: requirement.versionId };
    }));
    return accepted(result);
  } catch (error) {
    return errorResponse(error, 'Executive message failed');
  }
}
