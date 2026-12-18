import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, audit, errorResponse, parseBody } from '@/server/api';
import {
  adminAccountConfigured,
  adminActor,
  adminMfaConfigured,
  AuthenticationError,
  emergencyLoginEnabled,
  issueSession,
  sessionConfigured,
  sessionCookie,
  verifyAdminCredentials,
  verifyTotpCodeForAdmin,
} from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';
import {
  clearLoginThrottle,
  loginAttemptAllowed,
  recordLoginFailure,
  throttleKeyFor,
} from '@/server/login-throttle';
import { registerSession } from '@/server/session-registry';

export const runtime = 'nodejs';

const loginSchema = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(200),
  // #85（PO 決定④: MFA 必須）: TOTP 6 桁コード。欠落・不正は一般エラーで拒否する。
  totpCode: z.string().regex(/^\d{6}$/).optional(),
});

// Issue #159(d): 制限キーは Gateway が設定する信頼済みヘッダ由来の IP のみを使う。
// 旧実装の X-Forwarded-For 先頭値はクライアント偽装可能だったため廃止。
function throttleKeyOf(request: Request, username: string): string {
  return throttleKeyFor(request, username);
}

// ログインの合否は必ず監査に残す。DB 障害で監査が書けない場合は原因をログに残し、
// 認証応答そのものは隠さない（認証不可のまま原因不明にしない）。
// このルートは緊急ログイン（#106）のゲートを通過した経路のみため、監査に emergency: true を付す。
async function recordAuthAudit(
  action: string,
  actorId: string,
  actorRole: string,
  username: string,
  succeeded: boolean,
  extra: Record<string, unknown> = {},
) {
  try {
    await ensureDatabase();
    await withTransaction((client) =>
      audit(client, { id: actorId, role: actorRole }, action, 'auth', { username, succeeded, emergency: true, ...extra }),
    );
  } catch (error) {
    console.error('[auth] failed to record audit event', { action, message: String(error) });
  }
}

export async function POST(request: Request) {
  try {
    const body = await parseBody(request, loginSchema);
    const key = throttleKeyOf(request, body.username);
    // DB 障害時は例外が伝播し errorResponse 経由で 503（fail-closed）。
    const gate = await loginAttemptAllowed(key);
    if (!gate.allowed) throw new ApiError(429, 'Too many login attempts. Try again later.');
    // 緊急ログイン（#106）: フラグ無効時は管理者ログイン全体を 503 で拒否する。
    // #85: MFA シークレット未設定も同様に 503（MFA 必須の fail-closed 解釈・PO 確認事項 C3）。
    // どの条件が欠けているかを応答に漏らさないため、メッセージは共通のままとする。
    // 不足内容はサーバーログにのみ残す（runbook-rollback の 503 分類表と対応）。
    if (!emergencyLoginEnabled() || !adminAccountConfigured() || !sessionConfigured() || !adminMfaConfigured()) {
      const missing = [
        !emergencyLoginEnabled() ? 'AGENTSTACK_EMERGENCY_LOGIN_ENABLED' : null,
        !adminAccountConfigured() ? 'AGENTSTACK_ADMIN_PASSWORD_HASH' : null,
        !sessionConfigured() ? 'AGENTSTACK_SESSION_SECRET' : null,
        !adminMfaConfigured() ? 'AGENTSTACK_ADMIN_TOTP_SECRET' : null,
      ].filter(Boolean);
      console.error('[auth] login prerequisites missing', { missing });
      throw new ApiError(503, 'Admin sign-in is not configured on this deployment');
    }
    if (!verifyAdminCredentials(body.username, body.password)) {
      await recordLoginFailure(key);
      await recordAuthAudit('auth.login_failed', `anonymous:${body.username}`, 'anonymous', body.username, false);
      throw new AuthenticationError('Invalid username or password');
    }
    // #85: パスワード成功後の TOTP 検証。失敗しても「どちらの要素が失敗したか」を
    // 漏らさないため、パスワード失敗と同じ一般メッセージ・同じレート制限対象とする。
    if (!verifyTotpCodeForAdmin(body.totpCode ?? '')) {
      await recordLoginFailure(key);
      await recordAuthAudit('auth.login_failed', `anonymous:${body.username}`, 'anonymous', body.username, false, {
        password_ok: true,
        mfa_ok: false,
      });
      throw new AuthenticationError('Invalid username or password');
    }
    await clearLoginThrottle(key);
    const actor = adminActor(body.username);
    // #85: サーバー側セッションレジストリへ登録（fail-closed）。
    // 登録に失敗したセッションは失効管理の裏取りができないため、ログインそのものを失敗させる。
    const issued = issueSession(actor);
    try {
      await ensureDatabase();
      await registerSession({
        sid: issued.sid,
        userId: actor.id,
        role: actor.role,
        authMethod: 'emergency_password',
        userAgent: request.headers.get('user-agent'),
        expiresAt: issued.expiresAt,
      });
    } catch (error) {
      console.error('[auth] session registration failed', { message: String(error) });
      throw new ApiError(503, 'Sign-in is temporarily unavailable');
    }
    await recordAuthAudit('auth.login', actor.id, actor.role, body.username, true, { mfa: 'totp' });
    const response = NextResponse.json({ actor });
    response.headers.set('Set-Cookie', sessionCookie(issued.token));
    return response;
  } catch (error) {
    return errorResponse(error, 'Sign-in failed');
  }
}
