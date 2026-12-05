import { randomUUID } from 'node:crypto';
import { agentDefinitionSchema } from '@/contracts/workflow';
import { accepted, ApiError, audit, errorResponse, hashPayload, idempotencyKeyOf, idempotent, parseBody } from '@/server/api';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';
import { APPROVAL_TTL_DEFAULT_MINUTES } from '@/domain/approval-ttl';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const actor = getLocalActor(request);
    await ensureDatabase();
    const key = idempotencyKeyOf(request);
    const body = await parseBody(request, agentDefinitionSchema);
    const result = await withTransaction((client) => idempotent(client, actor.id, key, hashPayload({ op: 'agent_definition', body }), async () => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`agent-definition-${body.role}`]);
      const tools = await client.query('SELECT COUNT(*)::int AS count FROM tool_definitions WHERE name = ANY($1::text[])', [body.allowedTools]);
      if (tools.rows[0].count !== new Set(body.allowedTools).size) throw new ApiError(422, 'Unknown tool');
      const next = await client.query('SELECT COALESCE(MAX(version_number), 0) + 1 AS next FROM agent_definition_versions WHERE role = $1', [body.role]);
      const id = `agentdef-${randomUUID()}`;
      await client.query(
        `INSERT INTO agent_definition_versions (id, role, version_number, instructions, model, allowed_tools, allowed_child_agents, max_tool_calls, approval_ttl_minutes, work_type, status, created_by)
         VALUES ($1, $2, $3, $4, $5, $6::text[], $7::text[], $8, $9, $10, 'draft', $11)`,
        [id, body.role, next.rows[0].next, body.instructions, body.model, body.allowedTools, body.allowedChildAgents, body.maxToolCalls, body.approvalTtlMinutes ?? APPROVAL_TTL_DEFAULT_MINUTES, body.workType, actor.id],
      );
      await audit(client, actor, 'agent_definition_drafted', id, { role: body.role, versionNumber: next.rows[0].next, allowedChildAgents: body.allowedChildAgents, maxToolCalls: body.maxToolCalls, approvalTtlMinutes: body.approvalTtlMinutes ?? APPROVAL_TTL_DEFAULT_MINUTES, workType: body.workType });
      return { id, versionNumber: Number(next.rows[0].next) };
    }));
    return accepted(result);
  } catch (error) {
    return errorResponse(error, 'Agent definition failed');
  }
}
