import { NextResponse } from 'next/server';
import { ApiError, audit, errorResponse, requireApprover } from '@/server/api';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';
import { revokeSession } from '@/server/session-registry';

export const runtime = 'nodejs';

// #85: 特定セッションの即時失効（approver のみ）。監査 auth.session_revoked を残す。
// 対象不在は 404、失効済みは 409（操作結果を明示する）。
// 監査書き込みの失敗は失効取り消しの理由にならない（ログ残して 200 を返す）。
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    await ensureDatabase();
    const { id } = await context.params;
    const target = await revokeSession(id, actor.id);
    if (target === 'not_found') throw new ApiError(404, 'Session not found');
    if (target === 'already_revoked') throw new ApiError(409, 'Session is already revoked');
    try {
      await withTransaction((client) =>
        audit(client, actor, 'auth.session_revoked', id, { revokedBy: actor.id }),
      );
    } catch (auditError) {
      console.error('[auth] session revocation audit failed', { id, message: String(auditError) });
    }
    return NextResponse.json({ ok: true, id });
  } catch (error) {
    return errorResponse(error, 'Session revocation failed');
  }
}
