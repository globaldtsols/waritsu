import { NextResponse } from 'next/server';
import { ApiError, audit, errorResponse } from '@/server/api';
import {
  cookieValueOf,
  sessionCookie,
  signSession,
  type LocalActor,
} from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';
import { exchangeCodeForIdentity, OidcVerificationError, unsealFlowState } from '@/server/oidc';
import { OIDC_FLOW_COOKIE_NAME } from '../start/route';

export const runtime = 'nodejs';

function clearFlowCookie(): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${OIDC_FLOW_COOKIE_NAME}=; Path=/api/v1/auth/oidc; HttpOnly; SameSite=Lax; Max-Age=0` + secure;
}

// IdP からのリダイレクト受け口。code 検証 → id_token 検証 → グループ台帳でロール決定 → セッション発行。
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    if (url.searchParams.get('error')) {
      throw new ApiError(400, `IdP returned an error: ${url.searchParams.get('error')}`);
    }
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    if (!code || !state) throw new ApiError(400, 'Missing code or state');
    const flow = unsealFlowState(cookieValueOf(request, OIDC_FLOW_COOKIE_NAME));
    if (!flow || flow.state !== state) {
      throw new ApiError(400, 'Invalid or expired sign-in flow. Please retry.');
    }

    const identity = await exchangeCodeForIdentity({ code, flow });

    // グループ台帳照合: マッピングされたグループが 1 つでもあれば approver、なければ operator。
    let mappedRole: 'operator' | 'approver' = 'operator';
    if (identity.groups && identity.groups.length > 0) {
      await ensureDatabase();
      const rows = await withTransaction((client) =>
        client.query<{ role: string }>(
          'SELECT role FROM idp_group_mappings WHERE group_id = ANY($1) ORDER BY group_id',
          [identity.groups],
        ),
      );
      if (rows.rowCount) mappedRole = rows.rows[0].role === 'admin' ? 'approver' : 'operator';
    }

    const actor: LocalActor = {
      id: `idp:${identity.identifier}`,
      role: mappedRole,
      idpGroups: identity.groups,
    };
    try {
      await ensureDatabase();
      await withTransaction((client) =>
        audit(client, actor, 'auth.oidc_login', 'auth', {
          identifier: identity.identifier,
          groupCount: identity.groups?.length ?? 0,
          mapped: mappedRole === 'approver',
        }),
      );
    } catch (error) {
      // 監査書き込み失敗でログイン応答を隠さない（login ルートと同じ方針）。
      console.error('[auth] failed to record oidc_login audit', { message: String(error) });
    }

    const response = NextResponse.redirect(new URL('/', request.url).toString(), 302);
    response.headers.append('Set-Cookie', sessionCookie(signSession(actor)));
    response.headers.append('Set-Cookie', clearFlowCookie());
    return response;
  } catch (error) {
    if (error instanceof OidcVerificationError) {
      return errorResponse(new ApiError(401, 'IdP token verification failed'), 'OIDC callback failed');
    }
    return errorResponse(error, 'OIDC callback failed');
  }
}
