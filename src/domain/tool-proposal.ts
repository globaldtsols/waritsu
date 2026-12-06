// Issue #40（PH10/G3）: Tool 提案ロジックの共有 domain 関数。
// HTTP route（モックスクリプト経路）と Strata live runtime driver の両方から同じ台帳処理を
// 行うため、advisory lock・FOR UPDATE は呼び出し側が保持した状態で呼ぶ（CTO 助言: route 経由
// の個別トランザクションだと turn 確定と提案が同一 txn にならず幽霊 turn が生まれる）。
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { capabilityEnabled } from '../contracts/agent-adapter';
import { mockTicketUpdateSchema } from '../contracts/workflow';
import { actionDigest } from './action-digest';
import { ApiError, audit } from '../server/api';
import { APPROVAL_TTL_SETTING_KEY, resolveEffectiveApprovalTtlMinutes } from '../server/ttl-settings';
import { testHooksEnabled } from '../server/test-hooks';

const argumentSchemas = { mock_ticket_update: mockTicketUpdateSchema } as const;

export type ToolProposalInput = {
  toolName: string;
  arguments: Record<string, unknown>;
  faultInjection?: 'none' | 'outcome_unknown';
};

export type ProposalOptions = {
  // session_events に出す提案主体のラベル（例: 'モックAI' / 'Strata（live）'）。
  subjectLabel: string;
  // usage 台帳 evidence に載せる追加情報（例: { strataTurn: 3 }）。
  extraEvidence?: object;
  // 提案を要求した実行体（監査 requestedBy）。
  requestedBy: string;
  // usage_records の source（既定 'api'）。live driver は 'strata_runtime' を渡す（CTO/EE 指摘）。
  source?: string;
};

export type ProposalResult = { rejected: 'tool_call_limit_reached' } | { toolCallId: string; interactionId: string; actionDigest: string };

export async function proposeToolCallLocked(
  client: PoolClient,
  sessionId: string,
  body: ToolProposalInput,
  options: ProposalOptions,
): Promise<ProposalResult> {
  const session = await client.query(
    `SELECT se.state, se.released_at, sl.provider, sl.mode, d.allowed_tools, d.max_tool_calls, d.approval_ttl_minutes
     FROM sessions se JOIN agent_slots sl ON sl.slot_number = se.slot_number
     LEFT JOIN agent_definition_versions d ON d.id = se.agent_definition_version_id
     WHERE se.id = $1 FOR UPDATE OF se`,
    [sessionId],
  );
  if (!session.rowCount) throw new ApiError(404, 'Session not found');
  const current = session.rows[0];
  // 設計 §9 (B5)・FI-G01: faultInjection はテストフックゲート有効時のみ受け付ける。
  // live スロットセッションではゲート有無に関係なく常に 400（実外部系へのフォールト注入禁止）。
  if (body.faultInjection && body.faultInjection !== 'none') {
    if (!testHooksEnabled(process.env)) {
      throw new ApiError(400, 'faultInjection requires AGENTSTACK_ENABLE_TEST_HOOKS=1 (§9)');
    }
    if (current.mode === 'live') {
      throw new ApiError(400, 'faultInjection is not accepted for live-slot sessions (§9)');
    }
  }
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
  const used = await client.query('SELECT COUNT(*)::int AS count FROM tool_calls WHERE session_id = $1', [sessionId]);
  if (used.rows[0].count >= Number(current.max_tool_calls)) {
    await client.query(
      `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'limit_reached', 'Tool呼出し上限に達したため、追加の提案を拒否')`,
      [sessionId],
    );
    await audit(client, { id: 'runtime', role: 'system' }, 'tool_call_limit_reached', sessionId, { limit: current.max_tool_calls, requestedBy: options.requestedBy });
    return { rejected: 'tool_call_limit_reached' };
  }

  const digest = actionDigest(body.toolName, Number(tool.rows[0].version), args.data);
  const toolCallId = `toolcall-${randomUUID()}`;
  const interactionId = `request-tool-${randomUUID()}`;
  // Issue #116: ワークスペース オーバーライド（admin_settings 'approval.ttl_minutes'）を
  // 優先し、行がなければ Issue #81（P12）どおりピン中定義版の TTL（既定 240 分）で
  // DB 時計基準に算出する。
  const ttlSetting = await client.query('SELECT setting_value FROM admin_settings WHERE setting_key = $1', [APPROVAL_TTL_SETTING_KEY]);
  await client.query(
    `INSERT INTO interaction_requests (id, session_id, kind, title, prompt, options, state, version, expires_at)
     VALUES ($1, $2, 'permission', 'Tool実行の承認', $3, '["許可する", "拒否する"]'::jsonb, 'open', 1, clock_timestamp() + make_interval(mins => $4::int))`,
    [interactionId, sessionId, `${body.toolName}: ${args.data.ticketId} を ${args.data.status} に更新${args.data.comment ? `（${args.data.comment}）` : ''}。操作digest ${digest.slice(0, 12)}`, resolveEffectiveApprovalTtlMinutes(ttlSetting.rowCount ? String(ttlSetting.rows[0].setting_value) : undefined, current.approval_ttl_minutes)],
  );
  await client.query(
    `INSERT INTO tool_calls (id, session_id, tool_name, arguments, action_digest, interaction_id, fault_injection, state)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, 'approval_pending')`,
    [toolCallId, sessionId, body.toolName, JSON.stringify(args.data), digest, interactionId, body.faultInjection ?? 'none'],
  );
  await client.query(`UPDATE sessions SET state = 'waiting_approval', version = version + 1 WHERE id = $1`, [sessionId]);
  await client.query(
    `INSERT INTO usage_records (session_id, metric, quantity, source, evidence) VALUES ($1, 'tool_call_proposed', 1, $2, $3::jsonb)`,
    [sessionId, options.source ?? 'api', JSON.stringify({ toolCallId, toolName: body.toolName, ...options.extraEvidence })],
  );
  await client.query(
    `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'approval_requested', $2)`,
    [sessionId, `${options.subjectLabel}がTool実行を提案（${body.toolName}）。人間の承認待ち`],
  );
  await audit(client, { id: 'runtime', role: 'system' }, 'tool_call_proposed', toolCallId, { sessionId, actionDigest: digest, requestedBy: options.requestedBy });
  return { toolCallId, interactionId, actionDigest: digest };
}
