import { NextResponse } from 'next/server';
import { revocationSchema } from '@/contracts/interactions';
import { getLocalActor } from '@/server/auth';
import { errorResponse } from '@/server/api';
import { ensureDatabase, withTransaction } from '@/server/db';

export const runtime = 'nodejs';

// HR13（#61）: 承認済みだがまだ実行されていない Tool 呼び出しの承認を `revoked` にする。
// 取り消すのは「将来の実行能力」であり、消費済み（実行済み）や deny の承認は取り消せない。
// worker と同じセッション単位の advisory lock で直列化し、取消後に実行される競合を発生させない。
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = getLocalActor(request);
    if (actor.role !== 'approver') return NextResponse.json({ error: 'Approver role required' }, { status: 403 });
    await ensureDatabase();
    const { id } = await context.params;
    const body = revocationSchema.safeParse(await request.json().catch(() => null));
    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim();
    if (!body.success || !idempotencyKey || idempotencyKey.length > 120) {
      return NextResponse.json({ error: 'Revocation reason and Idempotency-Key are required' }, { status: 422 });
    }

    const result = await withTransaction(async (client) => {
      const located = await client.query(
        `SELECT tc.session_id FROM tool_approvals ta
         JOIN tool_calls tc ON tc.id = ta.tool_call_id WHERE ta.id = $1`,
        [id],
      );
      if (!located.rowCount) return { missing: true as const };
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [located.rows[0].session_id]);

      const current = await client.query(
        `SELECT ta.decision, ta.consumed_at, ta.revoked_at, ta.interaction_id, ta.tool_call_id,
           tc.state AS tool_state, tc.tool_name, ir.state AS interaction_state
         FROM tool_approvals ta
         JOIN tool_calls tc ON tc.id = ta.tool_call_id
         JOIN interaction_requests ir ON ir.id = ta.interaction_id
         WHERE ta.id = $1 FOR UPDATE OF ta`,
        [id],
      );
      if (!current.rowCount) return { missing: true as const };
      const approval = current.rows[0];

      if (approval.revoked_at) {
        const prior = await client.query(
          `SELECT 1 FROM audit_events WHERE action = 'approval_revoked' AND target_id = $1
             AND actor_id = $2 AND details->>'idempotencyKey' = $3`,
          [id, actor.id, idempotencyKey],
        );
        if (prior.rowCount) return { replayed: true as const, toolCallId: approval.tool_call_id as string };
        return { alreadyRevoked: true as const };
      }
      if (approval.decision !== 'allow') return { reason: 'Only an allow approval can be revoked' as const };
      if (approval.consumed_at || approval.tool_state !== 'approval_pending') {
        return { reason: 'Approval was already consumed or the tool call is no longer pending' as const };
      }
      if (approval.interaction_state !== 'responding') {
        return { reason: 'The related request is not in a revocable state' as const };
      }

      const revoked = await client.query(
        `UPDATE tool_approvals SET revoked_at = NOW(), revoked_by = $2, revoke_reason = $3
         WHERE id = $1 AND revoked_at IS NULL`,
        [id, actor.id, body.data.reason],
      );
      if (revoked.rowCount !== 1) throw new Error('revocation lost an unexpected race');
      await client.query(
        `UPDATE tool_calls SET state = 'rejected', result = '{"reason":"approval_revoked"}'::jsonb, updated_at = NOW()
         WHERE id = $1 AND state = 'approval_pending'`,
        [approval.tool_call_id],
      );
      await client.query(
        `UPDATE interaction_requests SET state = 'revoked' WHERE id = $1 AND state = 'responding'`,
        [approval.interaction_id],
      );
      // セッション待機は worker の deny と同じ扱いで解除する（取り消し=拒否として再開）。
      // キュー内の allow コマンドが残っていても worker は interaction を解決できず
      // failed で終了するため、実行は 0 回のままになる。
      await client.query(
        `UPDATE sessions SET state = 'running', last_response_at = NOW(), last_synced_at = NOW(), version = version + 1
         WHERE id = $1 AND state = 'waiting_approval'`,
        [located.rows[0].session_id],
      );
      await client.query(
        `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
         VALUES ($1, $2, 'approval_revoked', $3, $4::jsonb)`,
        [actor.id, actor.role, id, JSON.stringify({
          toolCallId: approval.tool_call_id,
          interactionId: approval.interaction_id,
          reason: body.data.reason,
          idempotencyKey,
        })],
      );
      await client.query(
        `INSERT INTO session_events (session_id, event_type, summary)
         VALUES ($1, 'approval_revoked', $2)`,
        [located.rows[0].session_id, `人間が実行前に承認を取り消しました。${approval.tool_name} は実行されません`],
      );
      return { revoked: true as const, toolCallId: approval.tool_call_id as string };
    });

    if ('missing' in result) return NextResponse.json({ error: 'Approval not found' }, { status: 404 });
    if ('reason' in result) return NextResponse.json({ error: result.reason }, { status: 409 });
    if ('alreadyRevoked' in result) return NextResponse.json({ error: 'Approval already revoked' }, { status: 409 });
    if ('replayed' in result) return NextResponse.json({ state: 'revoked', toolCallId: result.toolCallId, replayed: true }, { status: 200 });
    return NextResponse.json({ state: 'revoked', toolCallId: result.toolCallId }, { status: 200 });
  } catch (error) {
    return errorResponse(error, 'Revocation failed');
  }
}
