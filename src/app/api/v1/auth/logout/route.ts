import { NextResponse } from 'next/server';
import { clearedSessionCookie } from '@/server/auth';

export const runtime = 'nodejs';

// セッション Cookie を消すだけなので冪等。未ログインでも 200 を返す。
export async function POST() {
  const response = NextResponse.json({ ok: true });
  response.headers.set('Set-Cookie', clearedSessionCookie());
  return response;
}
