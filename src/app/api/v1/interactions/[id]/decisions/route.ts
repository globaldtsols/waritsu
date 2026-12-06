import { createHash, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { decisionSchema } from '@/contracts/interactions';
import { getLocalActor } from '@/server/auth';
import { ApiError, errorResponse } from '@/server/api';
import { ensureDatabase, withTransaction } from '@/server/db';
import { APPROVAL_TTL_SETTING_KEY, resolveEffectiveApprovalTtlMinutes } from '@/server/ttl-settings';

export const runtime = 'nodejs';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = getLocalActor(request);
    if (actor.role !== 'approver') return NextResponse.json({ error: 'Approver role required' }, { status: 403 });
    await ensureDatabase();
    const { id } = await context.params;
    const body = decisionSchema.safeParse(await request.json());
    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim();
    if (!body.success || !idempotencyKey || idempotencyKey.length > 120) {
      return NextResponse.json({ error: 'Valid decision, version, and Idempotency-Key are required' }, { status: 422 });
    }

    const payload = { decision: body.data.decision, reason: body.data.reason ?? '' };
    const payloadHash = createHash('sha256').update(JSON.stringify({ ...body.data, id })).digest('hex');
    const result = await withTransaction(async (client) => {
      const prior = await client.query(
        'SELECT id, payload_hash FROM commands WHERE actor_id = $1 AND idempotency_key = $2',
        [actor.id, idempotencyKey],
      );
      if (prior.rowCount) {
        if (prior.rows[0].payload_hash !== payloadHash) return { conflict: true as const };
        return { commandId: prior.rows[0].id as string, replayed: true as const };
      }

      const owner = await client.query('SELECT session_id FROM interaction_requests WHERE id = $1', [id]);
      if (owner.rowCount) await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [owner.rows[0].session_id]);
      const interaction = await client.query(
        `SELECT ir.*, se.id AS session_id,
                ir.expires_at > clock_timestamp() AS unexpired,
                adv.approval_ttl_minutes
         FROM interaction_requests ir
         JOIN sessions se ON se.id = ir.session_id
         LEFT JOIN agent_definition_versions adv ON adv.id = se.agent_definition_version_id
         WHERE ir.id = $1 FOR UPDATE OF ir`,
        [id],
      );
      if (!interaction.rowCount) return { missing: true as const };
      const current = interaction.rows[0];
      if (!['permission', 'budget'].includes(current.kind)) return { wrongKind: true as const };
      if (current.state !== 'open' || Number(current.version) !== body.data.expectedVersion) return { stale: true as const };
      // Issue #81（P12）: 失効判定は DB 時計（clock_timestamp）基準（JS/DB 時計のずれで
      // 有効期限をすり抜ける・過ぎ越しに誤 410 を出さない）。
      if (!current.unexpired) return { expired: true as const };

      const commandId = randomUUID();
      const commandType = current.kind === 'permission' ? 'permission_decision' : 'budget_decision';
      await client.query(
        `INSERT INTO commands (id, session_id, interaction_id, request_version, command_type, payload, payload_hash, idempotency_key, actor_id, state)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, 'pending')`,
        [commandId, current.session_id, id, current.version, commandType, JSON.stringify(payload), payloadHash, idempotencyKey, actor.id],
      );
      const changed = await client.query(
        `UPDATE interaction_requests SET state = 'responding'
         WHERE id = $1 AND version = $2 AND state = 'open'`,
        [id, current.version],
      );
      if (changed.rowCount !== 1) throw new ApiError(409, 'Request changed; refresh before deciding');
      const toolCall = await client.query(
        `SELECT id, action_digest FROM tool_calls WHERE interaction_id = $1 AND state = 'approval_pending' FOR UPDATE`,
        [id],
      );
      let approvalTtlMinutes: number | null = null;
      let approvalExpiresAt: Date | null = null;
      if (toolCall.rowCount) {
        // Issue #116: ワークスペース オーバーライド（admin_settings 'approval.ttl_minutes'）を
        // 優先し、行がなければ Issue #81（P12）どおり「決定時点＋ピン中定義版の TTL
        // （既定 240 分）」。interaction の回答期限（提案時点＋TTL）とは別寿命にする。
        const ttlSetting = await client.query('SELECT setting_value FROM admin_settings WHERE setting_key = $1', [APPROVAL_TTL_SETTING_KEY]);
        approvalTtlMinutes = resolveEffectiveApprovalTtlMinutes(
          ttlSetting.rowCount ? String(ttlSetting.rows[0].setting_value) : undefined,
          current.approval_ttl_minutes,
        );
        const inserted = await client.query(
          `INSERT INTO tool_approvals (id, tool_call_id, interaction_id, action_digest, decision, human_actor_id, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp() + make_interval(mins => $7::int))
           RETURNING expires_at`,
          [randomUUID(), toolCall.rows[0].id, id, toolCall.rows[0].action_digest, body.data.decision, actor.id, approvalTtlMinutes],
        );
        approvalExpiresAt = inserted.rows[0].expires_at;
      }
      await client.query('INSERT INTO outbox (command_id) VALUES ($1)', [commandId]);
      await client.query(
        `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
         VALUES ($1, $2, 'approval_decision_submitted', $3, $4::jsonb)`,
        // escalation レビュー対応: 適用した TTL と承認失効時刻を監査に残し、導出根拠を再現可能にする。
        [actor.id, actor.role, id, JSON.stringify({ commandId, requestVersion: current.version, decision: body.data.decision, approvalTtlMinutes, approvalExpiresAt })],
      );
      await client.query(
        `INSERT INTO session_events (session_id, event_type, summary)
         VALUES ($1, 'approval_decision', $2)`,
        [current.session_id, `人間が${body.data.decision === 'allow' ? '許可' : '拒否'}を選択。モック処理キューへ登録`],
      );
      return { commandId, replayed: false as const };
    });

    if ('conflict' in result) return NextResponse.json({ error: 'Idempotency-Key was already used with another payload' }, { status: 409 });
    if ('missing' in result) return NextResponse.json({ error: 'Request not found' }, { status: 404 });
    if ('wrongKind' in result) return NextResponse.json({ error: 'This request is not an approval' }, { status: 409 });
    if ('stale' in result) return NextResponse.json({ error: 'Request changed; refresh before deciding' }, { status: 409 });
    if ('expired' in result) return NextResponse.json({ error: 'Request expired' }, { status: 410 });
    return NextResponse.json({ commandId: result.commandId, state: 'pending', replayed: result.replayed }, { status: result.replayed ? 200 : 202 });
  } catch (error) {
    return errorResponse(error, 'Decision failed');
  }
}
