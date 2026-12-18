import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getLocalActor } from '@/server/auth';
import { audit, errorResponse, parseBody, requireApprover } from '@/server/api';
import { ensureDatabase, query, withTransaction } from '@/server/db';
import { killSwitchActive } from '@/server/kill-switch';

export const runtime = 'nodejs';

// Issue #159(b): kill switch の停止状態（共有ストレージ kill_switch_state）の
// 閲覧と切替。このルートは人間の判断 API のため kill switch 発動中も常に通過させる
// （停止は自動進行にのみ作用 — interaction 回答と同じ思想）。
// env（AGENTSTACK_KILL_SWITCH）は「常に停止」のローカル即時オーバーライドとして残り、
// DB フラグの解除はこの API（共有ストレージ）でのみ行い、全 replica に反映する。

const killSwitchPatchSchema = z.object({ active: z.boolean() });

export async function GET(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    await ensureDatabase();
    const result = await query<{ active: boolean; updated_by: string; updated_at: Date }>(
      'SELECT active, updated_by, updated_at FROM kill_switch_state WHERE id = TRUE',
    );
    const envActive = killSwitchActive();
    const dbActive = result.rows[0]?.active === true;
    return NextResponse.json({
      envActive,
      dbActive,
      halted: envActive || dbActive,
      updatedBy: result.rows[0]?.updated_by ?? null,
      updatedAt: result.rows[0]?.updated_at ?? null,
    });
  } catch (error) {
    return errorResponse(error, 'Kill switch state unavailable');
  }
}

export async function PUT(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    const body = await parseBody(request, killSwitchPatchSchema);
    await ensureDatabase();
    const row = await withTransaction(async (client) => {
      const updated = await client.query(
        `UPDATE kill_switch_state SET active = $1, updated_by = $2, updated_at = clock_timestamp()
         WHERE id = TRUE RETURNING active, updated_by, updated_at`,
        [body.active, actor.id],
      );
      await audit(client, actor, 'kill_switch_updated', 'kill_switch_state', { active: body.active });
      return updated.rows[0] as { active: boolean; updated_by: string; updated_at: Date };
    });
    return NextResponse.json({ active: row.active, updatedBy: row.updated_by, updatedAt: row.updated_at });
  } catch (error) {
    return errorResponse(error, 'Kill switch update failed');
  }
}