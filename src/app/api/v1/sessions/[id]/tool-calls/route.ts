import { randomUUID } from 'node:crypto';
import { capabilityEnabled } from '@/contracts/agent-adapter';
import { mockTicketUpdateSchema, toolCallProposalSchema } from '@/contracts/workflow';
import { actionDigest } from '@/domain/action-digest';
import { accepted, ApiError, audit, errorResponse, hashPayload, idempotencyKeyOf, idempotent, parseBody } from '@/server/api';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';

export const runtime = 'nodejs';

const argumentSchemas = { mock_ticket_update: mockTicketUpdateSchema } as const;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = getLocalActor(request);
    await ensureDatabase();
    const { id } = await context.params;
    const key = idempotencyKeyOf(request);
    const body = await parseBody(request, toolCallProposalSchema);
    const result = await withTransaction((client) => idempotent(client, actor.id, key, hashPayload({ op: 'tool_call', id, body }), async () => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [id]);
      const session = await client.query(
        `SELECT se.state, se.released_at, sl.provider, d.allowed_tools, d.max_tool_calls
         FROM sessions se JOIN agent_slots sl ON sl.slot_number = se.slot_number
         LEFT JOIN agent_definition_versions d ON d.id = se.agent_definition_version_id
         WHERE se.id = $1 FOR UPDATE OF se`,
        [id],
      );
      if (!session.rowCount) throw new ApiError(404, 'Session not found');
      const current = session.rows[0];
      if (current.released_at || current.state !== 'running') throw new ApiError(409, 'Session must be running to propose a tool call');
      if (!capabilityEnabled(current.provider, 'tool_call')) throw new ApiError(409, 'Provider capability is not verified');
      if (!current.allowed_tools?.includes(body.toolName)) throw new ApiError(403, 'Tool is not allowed by the pinned agent definition');
      const tool = await client.query('SELECT version, enabled, requires_approval FROM tool_definitions WHERE name = $1', [body.toolName]);
      const schema = argumentSchemas[body.toolName as keyof typeof argumentSchemas];
      if (!tool.rowCount || !tool.rows[0].enabled || !schema) throw new ApiError(403, 'Tool is not registered or enabled');
      const args = schema.safeParse(body.arguments);
      if (!args.success) throw new ApiError(422, 'Tool arguments are invalid');
      const target = await client.query('SELECT 1 FROM mock_tickets WHERE ticket_id = $1', [args.data.ticketId]);
      if (!target.rowCount) throw new ApiError(422, 'Tool target does not exist');
      const used = await client.query('SELECT COUNT(*)::int AS count FROM tool_calls WHERE session_id = $1', [id]);
      if (used.rows[0].count >= Number(current.max_tool_calls)) {
        await client.query(
          `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'limit_reached', 'Tool呼出し上限に達したため、追加の提案を拒否')`,
          [id],
        );
        await audit(client, actor, 'tool_call_limit_reached', id, { limit: current.max_tool_calls });
        return { rejected: 'tool_call_limit_reached' };
      }

      const digest = actionDigest(body.toolName, Number(tool.rows[0].version), args.data);
      const toolCallId = `toolcall-${randomUUID()}`;
      const interactionId = `request-tool-${randomUUID()}`;
      await client.query(
        `INSERT INTO interaction_requests (id, session_id, kind, title, prompt, options, state, version, expires_at)
         VALUES ($1, $2, 'permission', 'Tool実行の承認', $3, '["許可する", "拒否する"]'::jsonb, 'open', 1, NOW() + INTERVAL '1 hour')`,
        [interactionId, id, `${body.toolName}: ${args.data.ticketId} を ${args.data.status} に更新${args.data.comment ? `（${args.data.comment}）` : ''}。操作digest ${digest.slice(0, 12)}`],
      );
      await client.query(
        `INSERT INTO tool_calls (id, session_id, tool_name, arguments, action_digest, interaction_id, fault_injection, state)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, 'approval_pending')`,
        [toolCallId, id, body.toolName, JSON.stringify(args.data), digest, interactionId, body.faultInjection],
      );
      await client.query(`UPDATE sessions SET state = 'waiting_approval', version = version + 1 WHERE id = $1`, [id]);
      await client.query(
        `INSERT INTO usage_records (session_id, metric, quantity, source, evidence) VALUES ($1, 'tool_call_proposed', 1, 'api', $2::jsonb)`,
        [id, JSON.stringify({ toolCallId, toolName: body.toolName })],
      );
      await client.query(
        `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'approval_requested', $2)`,
        [id, `モックAIがTool実行を提案（${body.toolName}）。人間の承認待ち`],
      );
      await audit(client, { id: 'mock-runtime', role: 'system' }, 'tool_call_proposed', toolCallId, { sessionId: id, actionDigest: digest, requestedBy: actor.id });
      return { toolCallId, interactionId, actionDigest: digest };
    }));
    if ('rejected' in result) return Response.json({ error: 'Tool call limit reached' }, { status: 409 });
    return accepted(result);
  } catch (error) {
    return errorResponse(error, 'Tool call proposal failed');
  }
}
