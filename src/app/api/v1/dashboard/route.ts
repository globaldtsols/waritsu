import { NextResponse } from 'next/server';
import { ensureDatabase, query } from '@/server/db';
import { getLocalActor } from '@/server/auth';
import { errorResponse } from '@/server/api';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    // Issue #94: 管理メニューの表示可否（approver ロール）を画面に渡すため actor を保持する。
    const actor = getLocalActor(request);
    await ensureDatabase();
    const [slots, interactions, events, audits] = await Promise.all([
      query(`
        SELECT s.slot_number, s.role, s.label, s.provider, s.mode,
          se.id AS session_id, se.state AS session_state, se.started_at,
          se.last_response_at, se.last_synced_at, se.released_at,
          se.agent_definition_version_id, se.model, se.input_artifact_version_id,
          d.version_number AS definition_version, d.allowed_tools,
          t.id AS task_id, t.title AS task_title, t.status AS task_status, t.priority,
           mh.draft_text AS manual_draft_text, mh.saved_at AS manual_saved_at,
           mh.copied_at AS manual_copied_at, mh.reported_applied_at AS manual_reported_at,
           mh.version AS manual_version
        FROM agent_slots s
        LEFT JOIN slot_reservations sr ON sr.slot_number = s.slot_number AND sr.released_at IS NULL
        LEFT JOIN sessions se ON se.id = sr.session_id
        LEFT JOIN tasks t ON t.id = se.task_id
        LEFT JOIN manual_handoffs mh ON mh.session_id = se.id
        LEFT JOIN agent_definition_versions d ON d.id = se.agent_definition_version_id
        ORDER BY s.slot_number
      `),
      query(`
        SELECT ir.id, ir.kind, ir.title, ir.prompt, ir.options, ir.state,
          ir.version, ir.expires_at, se.slot_number, sl.label AS role_label,
          t.title AS task_title
        FROM interaction_requests ir
        JOIN sessions se ON se.id = ir.session_id
        JOIN agent_slots sl ON sl.slot_number = se.slot_number
        LEFT JOIN tasks t ON t.id = se.task_id
        WHERE ir.state IN ('open', 'responding')
        ORDER BY ir.expires_at ASC
      `),
      query(`
        SELECT ev.id, ev.session_id, ev.event_type, ev.summary, ev.created_at,
           sl.label AS role_label, ev.source
        FROM session_events ev
        JOIN sessions se ON se.id = ev.session_id
        JOIN agent_slots sl ON sl.slot_number = se.slot_number
        ORDER BY ev.created_at DESC, ev.id DESC
        LIMIT 30
      `),
      query(`
        SELECT id, actor_id, actor_role, action, target_id, details, created_at
        FROM audit_events ORDER BY created_at DESC, id DESC LIMIT 30
      `),
    ]);

    return NextResponse.json({
      mode: 'mock',
      identity: 'ローカル開発ユーザー · Approver',
      actorId: actor.id,
      actorRole: actor.role,
      slots: slots.rows.map((row) => ({
        slotNumber: Number(row.slot_number),
        role: row.role,
        label: row.label,
        provider: row.provider,
        mode: row.mode,
        session: row.session_id ? {
          id: row.session_id,
          state: row.session_state,
          startedAt: row.started_at,
          lastResponseAt: row.last_response_at,
          lastSyncedAt: row.last_synced_at,
          agentDefinitionVersionId: row.agent_definition_version_id,
          definitionVersion: row.definition_version ? Number(row.definition_version) : null,
          allowedTools: (row.allowed_tools ?? []) as string[],
          model: row.model,
          inputArtifactVersionId: row.input_artifact_version_id,
        } : null,
        task: row.task_id ? {
          id: row.task_id,
          title: row.task_title,
          status: row.task_status,
          priority: row.priority,
        } : null,
        manualHandoff: row.manual_version ? {
          draftText: row.manual_draft_text,
          savedAt: row.manual_saved_at,
          copiedAt: row.manual_copied_at,
          reportedAppliedAt: row.manual_reported_at,
          version: Number(row.manual_version),
        } : null,
      })),
      interactions: interactions.rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        title: row.title,
        prompt: row.prompt,
        options: row.options,
        state: row.state,
        version: row.version,
        expiresAt: row.expires_at,
        slotNumber: Number(row.slot_number),
        roleLabel: row.role_label,
        taskTitle: row.task_title,
      })),
      events: events.rows.map((row) => ({
        id: Number(row.id),
        sessionId: row.session_id,
        kind: row.event_type,
        summary: row.summary,
        createdAt: row.created_at,
        roleLabel: row.role_label,
          source: row.source,
      })),
      audits: audits.rows.map((row) => ({
        id: Number(row.id),
        actorId: row.actor_id,
        actorRole: row.actor_role,
        action: row.action,
        targetId: row.target_id,
        details: row.details,
        createdAt: row.created_at,
      })),
      tasks: (await query(`
        SELECT t.id, t.title, t.status, t.priority, t.assignee_slot, t.updated_at, t.assignee_role,
          t.requirement_version_id, t.acceptance_criteria, t.blocked_reason,
          COALESCE(ARRAY_AGG(d.depends_on_task_id) FILTER (WHERE d.depends_on_task_id IS NOT NULL), '{}') AS depends_on
        FROM tasks t LEFT JOIN task_dependencies d ON d.task_id = t.id
        GROUP BY t.id
        ORDER BY CASE t.status WHEN 'in_progress' THEN 0 WHEN 'review_pending' THEN 1 WHEN 'queued' THEN 2 ELSE 3 END, t.updated_at DESC, t.id
      `)).rows.map((row) => ({
        id: row.id,
        title: row.title,
        status: row.status,
        priority: row.priority,
        assigneeSlot: row.assignee_slot ? Number(row.assignee_slot) : null,
        assigneeRole: row.assignee_role,
        requirementVersionId: row.requirement_version_id,
        acceptanceCriteria: row.acceptance_criteria,
        blockedReason: row.blocked_reason,
        dependsOn: row.depends_on,
        updatedAt: row.updated_at,
      })),
      artifacts: (await query(`
        SELECT a.id AS artifact_id, a.kind, a.title, v.id, v.version_number, v.content, v.status,
          v.parent_version_ids, v.author_type, v.created_at
        FROM artifacts a JOIN artifact_versions v ON v.artifact_id = a.id
        ORDER BY a.created_at, a.id, v.version_number DESC
      `)).rows.map((row) => ({
        artifactId: row.artifact_id,
        kind: row.kind,
        title: row.title,
        versionId: row.id,
        versionNumber: Number(row.version_number),
        content: row.content,
        status: row.status,
        parentVersionIds: row.parent_version_ids,
        authorType: row.author_type,
        createdAt: row.created_at,
      })),
      // HR13（#61）: 承認済み・未実行（消費済みでも取り消し済みでもない）の承認。取り消し操作の対象。
      approvals: (await query(`
        SELECT ta.id, ta.tool_call_id, ta.action_digest, ta.expires_at, ir.id AS interaction_id,
          tc.tool_name, se.slot_number, sl.label AS role_label, t.title AS task_title
        FROM tool_approvals ta
        JOIN tool_calls tc ON tc.id = ta.tool_call_id
        JOIN interaction_requests ir ON ir.id = ta.interaction_id
        JOIN sessions se ON se.id = tc.session_id
        JOIN agent_slots sl ON sl.slot_number = se.slot_number
        LEFT JOIN tasks t ON t.id = se.task_id
        WHERE ta.decision = 'allow' AND ta.consumed_at IS NULL AND ta.revoked_at IS NULL
          AND tc.state = 'approval_pending'
        ORDER BY ta.created_at DESC
      `)).rows.map((row) => ({
        id: row.id,
        toolCallId: row.tool_call_id,
        toolName: row.tool_name,
        actionDigest: row.action_digest,
        interactionId: row.interaction_id,
        slotNumber: Number(row.slot_number),
        roleLabel: row.role_label,
        taskTitle: row.task_title,
        expiresAt: row.expires_at,
      })),
      toolCalls: (await query(`
        SELECT id, session_id, tool_name, arguments, action_digest, state, created_at
        FROM tool_calls
        WHERE state = 'outcome_unknown'
          OR id IN (SELECT id FROM tool_calls ORDER BY created_at DESC LIMIT 20)
        ORDER BY created_at DESC
      `)).rows.map((row) => ({
        id: row.id,
        sessionId: row.session_id,
        toolName: row.tool_name,
        arguments: row.arguments,
        actionDigest: row.action_digest,
        state: row.state,
        createdAt: row.created_at,
      })),
      usage: await query(`
        SELECT
          (SELECT COUNT(*) FROM tool_calls)::int AS tool_calls_total,
          (SELECT COUNT(*) FROM tool_calls WHERE state = 'succeeded')::int AS tool_calls_succeeded,
          (SELECT COUNT(*) FROM usage_records WHERE metric = 'intervention')::int AS interventions,
          (SELECT AVG((evidence->>'waitSeconds')::numeric) FROM usage_records WHERE metric = 'intervention') AS avg_wait_seconds,
          (SELECT COALESCE(SUM(quantity), 0) FROM usage_records WHERE metric = 'active_seconds') AS active_seconds
      `).then((result) => {
        const row = result.rows[0] ?? {};
        return {
          toolCallsTotal: Number(row.tool_calls_total ?? 0),
          toolCallsSucceeded: Number(row.tool_calls_succeeded ?? 0),
          interventions: Number(row.interventions ?? 0),
          avgWaitSeconds: row.avg_wait_seconds === null ? null : Number(row.avg_wait_seconds),
          activeSeconds: Number(row.active_seconds ?? 0),
        };
      }),
    });
  } catch (error) {
    return errorResponse(error, 'Dashboard unavailable');
  }
}
