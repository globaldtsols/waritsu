import { NextResponse } from 'next/server';
import { cookieValueOf, getLocalActor, SESSION_COOKIE_NAME, sessionTokenDetails } from '@/server/auth';
import { errorResponse, requireApprover } from '@/server/api';
import { ensureDatabase } from '@/server/db';
import { listActiveSessions } from '@/server/session-registry';

export const runtime = 'nodejs';

// #85: ログイン中セッション一覧（approver のみ・PO 確認事項 C2）。
// registry はアクティブ行（未失効・期限未来）のみ返し、自分のセッションに current を付す。
export async function GET(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    await ensureDatabase();
    const currentSid = sessionTokenDetails(cookieValueOf(request, SESSION_COOKIE_NAME))?.sid ?? null;
    const sessions = await listActiveSessions(currentSid);
    return NextResponse.json({ sessions });
  } catch (error) {
    return errorResponse(error, 'Sessions unavailable');
  }
}
