import { NextResponse } from 'next/server';
import { audit, errorResponse, requireApprover } from '@/server/api';
import { cookieValueOf, getLocalActor, SESSION_COOKIE_NAME, sessionTokenDetails } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';
import { revokeAllSessions } from '@/server/session-registry';

export const runtime = 'nodejs';

// #85: インシデント時の全セッション失効（approver のみ）。自分自身（current）は除外し、
// 操作者自身が予期せずログアウトするのを防ぐ。監査 auth.sessions_revoked_all を残す。
// 監査書き込みの失敗は失効取り消しの理由にならない（ログ残して 200 を返す）。
export async function POST(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    await ensureDatabase();
    const currentSid = sessionTokenDetails(cookieValueOf(request, SESSION_COOKIE_NAME))?.sid ?? null;
    const revoked = await revokeAllSessions(currentSid, actor.id);
    try {
      await withTransaction((client) =>
        audit(client, actor, 'auth.sessions_revoked_all', 'auth', { revoked, excludedCurrent: currentSid }),
      );
    } catch (auditError) {
      console.error('[auth] revoke-all audit failed', { revoked, message: String(auditError) });
    }
    return NextResponse.json({ ok: true, revoked });
  } catch (error) {
    return errorResponse(error, 'Session revocation failed');
  }
}
