import { createHash, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { capabilityEnabled } from '@/contracts/agent-adapter';
import { getLocalActor } from '@/server/auth';
import { errorResponse } from '@/server/api';
import { ensureDatabase, query, withTransaction } from '@/server/db';
import { evaluateLlmUse } from '@/server/llm-permissions';
import { killSwitchActive, killSwitchHalted } from '@/server/kill-switch';

export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    // PH10/G3 kill switch: 新規 Session 起動（ランタイム側の自動進行）のみ止める。
    if (killSwitchActive()) {
      return NextResponse.json({ error: 'Kill switch is active: starting new sessions is stopped' }, { status: 503 });
    }
    const actor = getLocalActor(request);
    await ensureDatabase();
    // Issue #159(b): 実行前の停止判定を共有ストレージ（env OR DB フラグ）で行う。
    // revision 重複起動を想定し、env だけではなく replica 全体で停止状態を共有する。
    if (await killSwitchHalted(query)) {
      return NextResponse.json({ error: 'Kill switch is active: starting new sessions is stopped' }, { status: 503 });
    }
    const { id: taskId } = await context.params;
    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim();
    if (!idempotencyKey || idempotencyKey.length > 120) {
      return NextResponse.json({ error: 'Idempotency-Key is required' }, { status: 422 });
    }
    const payloadHash = createHash('sha256').update(JSON.stringify({ taskId })).digest('hex');

    const result = await withTransaction(async (client) => {
      const prior = await client.query(
        'SELECT id, payload_hash FROM commands WHERE actor_id = $1 AND idempotency_key = $2',
        [actor.id, idempotencyKey],
      );
      if (prior.rowCount) {
        if (prior.rows[0].payload_hash !== payloadHash) return { conflict: true as const };
        return { commandId: prior.rows[0].id as string, replayed: true as const };
      }

      const task = await client.query(
        `SELECT t.id, t.status, t.assignee_role, t.requirement_version_id, v.status AS requirement_status
         FROM tasks t LEFT JOIN artifact_versions v ON v.id = t.requirement_version_id
         WHERE t.id = $1 FOR UPDATE OF t`,
        [taskId],
      );
      if (!task.rowCount) return { missing: true as const };
      const current = task.rows[0];
      if (!['queued', 'changes_requested'].includes(current.status)) return { notQueued: true as const };
      if (current.requirement_version_id && current.requirement_status !== 'approved') return { notApproved: true as const };
      const pendingDependencies = await client.query(
        `SELECT COUNT(*)::int AS count FROM task_dependencies d JOIN tasks t ON t.id = d.depends_on_task_id
         WHERE d.task_id = $1 AND t.status <> 'completed'`,
        [taskId],
      );
      if (pendingDependencies.rows[0].count > 0) return { dependenciesPending: true as const };

      const slot = await client.query(`
        SELECT s.slot_number, s.provider, s.role, s.mode, d.id AS definition_id, d.model
        FROM agent_slots s
        LEFT JOIN agent_definition_versions d ON d.role = COALESCE($1::text, s.role) AND d.status = 'active'
        WHERE s.enabled AND s.mode IN ('mock','live') AND ($1::text IS NULL OR s.role = $1 OR NOT EXISTS (
          SELECT 1 FROM agent_slots m WHERE m.enabled AND m.mode IN ('mock','live') AND m.role = $1
        )) AND NOT EXISTS (
          SELECT 1 FROM slot_reservations r
          WHERE r.slot_number = s.slot_number AND r.released_at IS NULL
        )
        ORDER BY (s.mode = 'mock') DESC, s.slot_number
        LIMIT 1
        FOR UPDATE OF s SKIP LOCKED
      `, [current.assignee_role]);
      if (slot.rowCount && !capabilityEnabled(slot.rows[0].provider, 'start')) return { unsupported: true as const };
      if (slot.rowCount && !slot.rows[0].definition_id) return { missingDefinition: true as const };
      if (!slot.rowCount) {
        // キュー保持理由を分離する: 空きモック枠そのものが無い場合と、
        // 役割一致枠の待ち（または競合ロック）場合を監査で区別できるようにする。
        const diagnostic = await client.query(
          `SELECT EXISTS (
             SELECT 1 FROM agent_slots m
             WHERE m.enabled AND m.mode IN ('mock','live') AND NOT EXISTS (
               SELECT 1 FROM slot_reservations r WHERE r.slot_number = m.slot_number AND r.released_at IS NULL
             )
           ) AS any_free_mock`,
        );
        const reason = diagnostic.rows[0].any_free_mock ? 'role_slot_busy_or_locked' : 'no_free_slot';
        await client.query(
          `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
           VALUES ($1, $2, 'task_kept_queued', $3, $4::jsonb)`,
          [actor.id, actor.role, taskId, JSON.stringify({ reason, assigneeRole: current.assignee_role ?? null })],
        );
        return { queued: true as const, reason };
      }

      // Issue #48 Phase 1: provider 起動前に IdPグループ→ロール→許可リストを fail-closed で評価。
      // 拒否時は監査 llm_permission_denied を残して 403（セッションは作成しない）。
      const permission = await evaluateLlmUse(client, actor, slot.rows[0].provider as string);
      if (!permission.allowed) {
        await client.query(
          `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
           VALUES ($1, $2, 'llm_permission_denied', $3, $4::jsonb)`,
          [actor.id, actor.role, taskId, JSON.stringify({
            provider: slot.rows[0].provider,
            reason: permission.reason,
            roleSnapshotId: null,
            idpRole: permission.role ?? null,
            transitionalPermission: permission.transitional ?? false,
            traceId: randomUUID(),
          })],
        );
        return { permissionDenied: true as const, reason: permission.reason };
      }

      const slotNumber = Number(slot.rows[0].slot_number);
      const slotRole = slot.rows[0].role as string;
      const slotMode = slot.rows[0].mode as string;
      const roleMatched = !current.assignee_role || slotRole === current.assignee_role;
      const sessionId = randomUUID();
      const commandId = randomUUID();
      await client.query(
        `INSERT INTO sessions (id, slot_number, task_id, state, agent_definition_version_id, input_artifact_version_id, model)
         VALUES ($1, $2, $3, 'starting', $4, $5, $6)`,
        [sessionId, slotNumber, taskId, slot.rows[0].definition_id, current.requirement_version_id, slot.rows[0].model],
      );
      await client.query('INSERT INTO slot_reservations (slot_number, session_id) VALUES ($1, $2)', [slotNumber, sessionId]);
      await client.query(
        `UPDATE tasks SET status = 'in_progress', assignee_slot = $2, blocked_reason = NULL, updated_at = NOW() WHERE id = $1`,
        [taskId, slotNumber],
      );
      await client.query(
        `INSERT INTO commands (id, session_id, task_id, command_type, payload, payload_hash, idempotency_key, actor_id, state)
         VALUES ($1, $2, $3, 'start_task', '{}'::jsonb, $4, $5, $6, 'pending')`,
        [commandId, sessionId, taskId, payloadHash, idempotencyKey, actor.id],
      );
      await client.query('INSERT INTO outbox (command_id) VALUES ($1)', [commandId]);
      await client.query(
        `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
         VALUES ($1, $2, 'mock_task_start_requested', $3, $4::jsonb)`,
        [actor.id, actor.role, taskId, JSON.stringify({ sessionId, slotNumber, commandId, agentDefinitionVersionId: slot.rows[0].definition_id, inputArtifactVersionId: current.requirement_version_id, roleRequested: current.assignee_role ?? null, slotRole, slotMode, roleMatched, llmPermissionSnapshotId: permission.snapshotId ?? null, llmPermissionRole: permission.role ?? null, llmPermissionsDigests: { mappings: permission.mappingsDigest, allowlist: permission.allowlistDigest }, transitionalPermission: permission.transitional ?? false })],
      );
      return { commandId, sessionId, slotNumber, replayed: false as const };
    });

    if ('conflict' in result) return NextResponse.json({ error: 'Idempotency-Key was already used with another payload' }, { status: 409 });
    if ('missing' in result) return NextResponse.json({ error: 'Task not found' }, { status: 404 });
    if ('notQueued' in result) return NextResponse.json({ error: 'Task is not queued' }, { status: 409 });
    if ('notApproved' in result) return NextResponse.json({ error: 'Task requirement version is not approved' }, { status: 409 });
    if ('dependenciesPending' in result) return NextResponse.json({ error: 'Task dependencies are not completed' }, { status: 409 });
    if ('unsupported' in result) return NextResponse.json({ error: 'Provider capability is not verified' }, { status: 409 });
    if ('missingDefinition' in result) return NextResponse.json({ error: 'No active agent definition for the assigned role' }, { status: 409 });
    if ('queued' in result) return NextResponse.json({ state: 'queued', reason: result.reason }, { status: 202 });
    if ('permissionDenied' in result) {
      return NextResponse.json({ error: 'LLM permission denied for this provider', reason: result.reason }, { status: 403 });
    }
    return NextResponse.json({ ...result, state: 'starting' }, { status: result.replayed ? 200 : 202 });
  } catch (error) {
    return errorResponse(error, 'Task start failed');
  }
}
