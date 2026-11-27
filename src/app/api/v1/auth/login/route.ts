import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, audit, errorResponse, parseBody } from '@/server/api';
import {
  adminAccountConfigured,
  adminActor,
  AuthenticationError,
  clearLoginThrottle,
  loginAttemptAllowed,
  recordLoginFailure,
  sessionConfigured,
  sessionCookie,
  signSession,
  verifyAdminCredentials,
} from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';

export const runtime = 'nodejs';

const loginSchema = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(200),
});

function throttleKeyOf(request: Request, username: string): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'local';
  return `${ip}|${username}`;
}

// ログイン成败は必ず監査に残す。DB 障害で監査が書けない場合は原因をログに残し、
// 認証応答そのものは隠さない（認証不可のまま原因不明にしない）。
async function recordAuthAudit(action: string, actorId: string, actorRole: string, username: string, succeeded: boolean) {
  try {
    await ensureDatabase();
    await withTransaction((client) =>
      audit(client, { id: actorId, role: actorRole }, action, 'auth', { username, succeeded }),
    );
  } catch (error) {
    console.error('[auth] failed to record audit event', { action, message: String(error) });
  }
}

export async function POST(request: Request) {
  try {
    const body = await parseBody(request, loginSchema);
    const key = throttleKeyOf(request, body.username);
    const gate = loginAttemptAllowed(key);
    if (!gate.allowed) throw new ApiError(429, 'Too many login attempts. Try again later.');
    if (!adminAccountConfigured() || !sessionConfigured()) {
      throw new ApiError(503, 'Admin sign-in is not configured on this deployment');
    }
    if (!verifyAdminCredentials(body.username, body.password)) {
      recordLoginFailure(key);
      await recordAuthAudit('auth.login_failed', `anonymous:${body.username}`, 'anonymous', body.username, false);
      throw new AuthenticationError('Invalid username or password');
    }
    clearLoginThrottle(key);
    const actor = adminActor(body.username);
    await recordAuthAudit('auth.login', actor.id, actor.role, body.username, true);
    const response = NextResponse.json({ actor });
    response.headers.set('Set-Cookie', sessionCookie(signSession(actor)));
    return response;
  } catch (error) {
    return errorResponse(error, 'Sign-in failed');
  }
}
