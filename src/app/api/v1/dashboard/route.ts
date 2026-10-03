import { NextResponse } from 'next/server';
import { ensureDatabase, query } from '@/server/db';
import { getLocalActor } from '@/server/auth';

export const runtime = 'nodejs';

export async function GET() {
  try {
    getLocalActor();
    await ensureDatabase();
    const [slots, interactions, events, audits] = await Promise.all([
      query(`
        SELECT s.slot_number, s.role, s.label, s.provider, s.mode,
          se.id AS session_id, se.state AS session_state, se.started_at,
          se.last_response_at, se.last_synced_at, se.released_at,
          t.id AS task_id, t.title AS task_title, t.status AS task_status, t.priority,
           mh.draft_text AS manual_draft_text, mh.saved_at AS manual_saved_at,
           mh.copied_at AS manual_copied_at, mh.reported_applied_at AS manual_reported_at,
           mh.version AS manual_version
        FROM agent_slots s
        LEFT JOIN slot_reservations sr ON sr.slot_number = s.slot_number AND sr.released_at IS NULL
        LEFT JOIN sessions se ON se.id = sr.session_id
        LEFT JOIN tasks t ON t.id = se.task_id
        LEFT JOIN manual_handoffs mh ON mh.session_id = se.id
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
        SELECT id, title, status, priority, assignee_slot, updated_at
        FROM tasks ORDER BY CASE status WHEN 'in_progress' THEN 0 WHEN 'review_pending' THEN 1 WHEN 'queued' THEN 2 ELSE 3 END, updated_at DESC
      `)).rows.map((row) => ({
        id: row.id,
        title: row.title,
        status: row.status,
        priority: row.priority,
        assigneeSlot: row.assignee_slot ? Number(row.assignee_slot) : null,
        updatedAt: row.updated_at,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Dashboard unavailable';
    const status = message.includes('authentication') || message.includes('disabled') ? 401 : 503;
    return NextResponse.json({ error: message }, { status });
  }
}
