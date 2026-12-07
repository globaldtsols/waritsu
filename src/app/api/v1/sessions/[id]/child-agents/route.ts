import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { capabilityEnabled } from '@/contracts/agent-adapter';
import { childAgentReportSchema } from '@/contracts/workflow';
import { accepted, ApiError, audit, errorResponse, hashPayload, idempotencyKeyOf, idempotent, parseBody } from '@/server/api';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';
import { APPROVAL_TTL_SETTING_KEY, resolveEffectiveApprovalTtlMinutes } from '@/server/ttl-settings';

export const runtime = 'nodejs';

// PH9（Issue #8・AT13）: 子エージェント発生報告の受付（Adapter 契約フック）。
// 検知は「実行監視」ではなく Adapter の申告を正とする。ホワイトリスト（抑制根拠）に
// ない子は即隔離し、人間の判断が付くまで同一 Session の子発生報告を拒否して
// 新規起動を止める（AT13「予期せぬ子の発生は隔離と新規起動停止」）。
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = getLocalActor(request);
    await ensureDatabase();
    const { id } = await context.params;
    const key = idempotencyKeyOf(request);
    const body = await parseBody(request, childAgentReportSchema);
    const result = await withTransaction((client) => idempotent(client, actor.id, key, hashPayload({ op: 'child_agent', id, body }), async () => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [id]);
      const session = await client.query(
        `SELECT se.state, se.released_at, sl.provider, d.id AS definition_id, d.allowed_child_agents, d.approval_ttl_minutes
         FROM sessions se JOIN agent_slots sl ON sl.slot_number = se.slot_number
         LEFT JOIN agent_definition_versions d ON d.id = se.agent_definition_version_id
         WHERE se.id = $1 FOR UPDATE OF se`,
        [id],
      );
      if (!session.rowCount) throw new ApiError(404, 'Session not found');
      const current = session.rows[0];
      if (current.released_at || !['running', 'starting', 'waiting_input'].includes(current.state)) {
        throw new ApiError(409, 'Session is not live for child agent reports');
      }
      if (!capabilityEnabled(current.provider, 'child_agents')) throw new ApiError(409, 'Provider capability is not verified');

      const prior = await client.query('SELECT id, state FROM child_agent_events WHERE session_id = $1 AND child_ref = $2', [id, body.childRef]);
      if (prior.rowCount) {
        // 注意: 外側の idempotent が key 単位の replayed を付与するため、
        // child_ref 単位の再報告判定は duplicateRef で返す。
        return { id: prior.rows[0].id, state: prior.rows[0].state as string, duplicateRef: true as const };
      }

      // 隔離判断待ちの間にさらなる子発生があれば記録して拒否し、新規起動を止める。
      const blocking = await client.query(
        `SELECT ce.interaction_id FROM child_agent_events ce
         JOIN interaction_requests ir ON ir.id = ce.interaction_id
         WHERE ce.session_id = $1 AND ce.state = 'isolated' AND ir.state IN ('open', 'responding')
         ORDER BY ce.reported_at LIMIT 1`,
        [id],
      );
      if (blocking.rowCount) {
        const refusedId = `childagent-${randomUUID()}`;
        const isolationInteractionId = blocking.rows[0].interaction_id as string;
        await client.query(
          `INSERT INTO child_agent_events (id, session_id, provider, child_ref, child_kind, state, interaction_id)
           VALUES ($1, $2, $3, $4, $5, 'refused_while_isolated', $6)`,
          [refusedId, id, current.provider, body.childRef, body.childKind, isolationInteractionId],
        );
        await client.query(
          `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'child_agent_refused', $2)`,
          [id, `隔離判断未完了のため子エージェント（${body.childKind}）の発生を拒否し、新規起動を停止`],
        );
        await audit(client, { id: 'mock-runtime', role: 'system' }, 'child_agent_report_refused', refusedId, {
          sessionId: id, childKind: body.childKind, isolationInteractionId,
        });
        return { isolationPending: isolationInteractionId };
      }

      const whitelisted = ((current.allowed_child_agents as string[] | null) ?? []).includes(body.childKind);
      const eventId = `childagent-${randomUUID()}`;
      if (whitelisted) {
        await client.query(
          `INSERT INTO child_agent_events (id, session_id, provider, child_ref, child_kind, state, suppression_basis)
           VALUES ($1, $2, $3, $4, $5, 'detected', $6)`,
          [eventId, id, current.provider, body.childRef, body.childKind, `definition:${current.definition_id}`],
        );
        await client.query(
          `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'child_agent_detected', $2)`,
          [id, `定義ホワイトリスト内のエージェントが子（${body.childKind}）を検知。抑制根拠ありのため継続`],
        );
        await audit(client, { id: 'mock-runtime', role: 'system' }, 'child_agent_detected', eventId, { sessionId: id, childKind: body.childKind, definitionId: current.definition_id });
        return { id: eventId, state: 'detected' as const, suppressionBasis: `definition:${current.definition_id}` };
      }

      const interactionId = `request-child-${randomUUID()}`;
      // Issue #116: ワークスペース オーバーライド（admin_settings 'approval.ttl_minutes'）を
      // 優先し、行がなければ Issue #81（P12）どおりピン中定義版の TTL（既定 240 分）で
      // DB 時計基準に算出する。
      const ttlSetting = await client.query('SELECT setting_value FROM admin_settings WHERE setting_key = $1', [APPROVAL_TTL_SETTING_KEY]);
      await client.query(
        `INSERT INTO interaction_requests (id, session_id, kind, title, prompt, options, state, version, expires_at)
         VALUES ($1, $2, 'permission', '予期せぬ子エージェントの検知', $3, '["許可（都度根拠を与える）", "拒否（隔離を維持）"]'::jsonb, 'open', 1, clock_timestamp() + make_interval(mins => $4::int))`,
        [interactionId, id, `抑制根拠のない子エージェント（${body.childKind}・${body.childRef}）を検知し、隔離しました。許可する場合のみ今後の同種発生に対して都度の抑制根拠を与えます。`, resolveEffectiveApprovalTtlMinutes(ttlSetting.rowCount ? String(ttlSetting.rows[0].setting_value) : undefined, current.approval_ttl_minutes)],
      );
      await client.query(
        `INSERT INTO child_agent_events (id, session_id, provider, child_ref, child_kind, state, interaction_id)
         VALUES ($1, $2, $3, $4, $5, 'isolated', $6)`,
        [eventId, id, current.provider, body.childRef, body.childKind, interactionId],
      );
      await client.query(
        `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'child_agent_isolated', $2)`,
        [id, `抑制根拠のない子エージェント（${body.childKind}）を検知し、隔離。判断が付くまで新規の子発生は拒否`],
      );
      await audit(client, { id: 'mock-runtime', role: 'system' }, 'child_agent_isolation', eventId, { sessionId: id, childKind: body.childKind, childRef: body.childRef, interactionId, reportedBy: actor.id });
      return { id: eventId, state: 'isolated' as const, interactionId };
    }));
    if ('isolationPending' in result) {
      return NextResponse.json({ error: 'Child agent isolation decision pending', isolationInteractionId: result.isolationPending }, { status: 409 });
    }
    return accepted(result);
  } catch (error) {
    return errorResponse(error, 'Child agent report failed');
  }
}
