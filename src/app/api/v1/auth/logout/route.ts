import { NextResponse } from 'next/server';
import { cookieValueOf, clearedSessionCookie, SESSION_COOKIE_NAME, sessionTokenDetails } from '@/server/auth';
import { ensureDatabase } from '@/server/db';
import { revokeSession } from '@/server/session-registry';

export const runtime = 'nodejs';

// セッション Cookie を消し、#85 ではサーバー側レジストリでも失効として登録する（best-effort）。
// Cookie 消去は冪等なので未ログインでも 200 を返す。レジストリ更新に失敗しても
// Cookie は消す（クライアント側は未認証になり、proxy が再ログインを促す）。
export async function POST(request: Request) {
  const details = sessionTokenDetails(cookieValueOf(request, SESSION_COOKIE_NAME));
  if (details?.sid) {
    try {
      await ensureDatabase();
      await revokeSession(details.sid, details.actor.id);
    } catch (error) {
      console.error('[auth] logout revocation failed', { message: String(error) });
    }
  }
  const response = NextResponse.json({ ok: true });
  response.headers.set('Set-Cookie', clearedSessionCookie());
  return response;
}
