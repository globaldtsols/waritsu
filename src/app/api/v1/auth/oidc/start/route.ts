import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { discoverOidc, newFlowState, oidcConfigured, redirectUriFor, sealFlowState } from '@/server/oidc';
import { sessionConfigured } from '@/server/auth';
import { ApiError, errorResponse } from '@/server/api';

export const runtime = 'nodejs';

export const OIDC_FLOW_COOKIE_NAME = 'agentstack_oidc_flow';

// Entra ID（または任意の OIDC IdP）へのログイン開始。Authorization Code + PKCE (S256)。
// 未設定時は 503（fail-closed）。
export async function GET(request: Request) {
  try {
    if (!oidcConfigured() || !sessionConfigured()) {
      throw new ApiError(503, 'OIDC sign-in is not configured on this deployment');
    }
    const redirectUri = redirectUriFor(request);
    const flow = newFlowState(redirectUri);
    const discovery = await discoverOidc();
    const url = new URL(discovery.authorizationEndpoint);
    url.searchParams.set('client_id', process.env.AGENTSTACK_OIDC_CLIENT_ID!.trim());
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid profile email');
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('state', flow.state);
    url.searchParams.set('nonce', flow.nonce);
    url.searchParams.set('code_challenge', createHash('sha256').update(flow.verifier).digest('base64url'));
    url.searchParams.set('code_challenge_method', 'S256');
    const response = NextResponse.redirect(url.toString(), 302);
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    response.headers.append(
      'Set-Cookie',
      `${OIDC_FLOW_COOKIE_NAME}=${sealFlowState(flow)}; Path=/api/v1/auth/oidc; HttpOnly; SameSite=Lax; Max-Age=600` + secure,
    );
    return response;
  } catch (error) {
    return errorResponse(error, 'OIDC sign-in start failed');
  }
}
