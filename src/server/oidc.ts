import { createHash, createHmac, createPublicKey, createVerify, randomBytes, timingSafeEqual } from 'node:crypto';
import { sanitizeIdpGroups } from './llm-permissions';

// Issue #48 Phase 1: Entra ID（Entra External ID でも可）との OIDC Authorization Code + PKCE 連携。
// 公開クライアント（シークレット不要）として動作する。未設定時は無効（503）。
//
// 環境変数:
//   AGENTSTACK_OIDC_ISSUER        … テナントの Issuer（例: https://login.microsoftonline.com/<tenant>/v2.0）
//   AGENTSTACK_OIDC_CLIENT_ID     … アプリ登録のクライアント ID
//   AGENTSTACK_OIDC_REDIRECT_URI  … 任意。未設定時はリクエストの Origin から組み立てる
//   AGENTSTACK_OIDC_GROUPS_CLAIM  … 任意。グループクレーム名（デフォルト 'groups'）

export class OidcConfigError extends Error {}
export class OidcVerificationError extends Error {}

const DISCOVERY_TTL_MS = 10 * 60 * 1000;
let discoveryCache: { at: number; value: OidcDiscovery } | null = null;

export type OidcDiscovery = {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
};

export function oidcConfigured(): boolean {
  return Boolean(process.env.AGENTSTACK_OIDC_ISSUER?.trim() && process.env.AGENTSTACK_OIDC_CLIENT_ID?.trim());
}

function issuer(): string {
  const value = process.env.AGENTSTACK_OIDC_ISSUER?.trim();
  if (!value) throw new OidcConfigError('AGENTSTACK_OIDC_ISSUER is not configured');
  return value.replace(/\/$/, '');
}

function clientId(): string {
  const value = process.env.AGENTSTACK_OIDC_CLIENT_ID?.trim();
  if (!value) throw new OidcConfigError('AGENTSTACK_OIDC_CLIENT_ID is not configured');
  return value;
}

export function groupsClaimName(): string {
  return process.env.AGENTSTACK_OIDC_GROUPS_CLAIM?.trim() || 'groups';
}

export async function discoverOidc(force = false): Promise<OidcDiscovery> {
  if (!force && discoveryCache && Date.now() - discoveryCache.at < DISCOVERY_TTL_MS) {
    return discoveryCache.value;
  }
  const response = await fetch(`${issuer()}/.well-known/openid-configuration`, { cache: 'no-store' });
  if (!response.ok) throw new OidcConfigError(`OIDC discovery failed (${response.status})`);
  const doc = (await response.json()) as Record<string, unknown>;
  const value: OidcDiscovery = {
    authorizationEndpoint: String(doc.authorization_endpoint ?? ''),
    tokenEndpoint: String(doc.token_endpoint ?? ''),
    jwksUri: String(doc.jwks_uri ?? ''),
  };
  if (!value.authorizationEndpoint || !value.tokenEndpoint || !value.jwksUri) {
    throw new OidcConfigError('OIDC discovery document is incomplete');
  }
  discoveryCache = { at: Date.now(), value };
  return value;
}

export function redirectUriFor(request: Request): string {
  const configured = process.env.AGENTSTACK_OIDC_REDIRECT_URI?.trim();
  if (configured) return configured;
  return new URL('/api/v1/auth/oidc/callback', request.url).toString();
}

// ---- PKCE (S256) ----

export type PkcePair = { verifier: string; challenge: string };

export function makePkce(): PkcePair {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

// ---- state/nonce の署名（CSRF 対策。サーバー側で state を持たない構成） ----

function hmac(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

function sessionSecret(): string {
  const secret = process.env.AGENTSTACK_SESSION_SECRET?.trim();
  if (!secret || secret.length < 32) throw new OidcConfigError('AGENTSTACK_SESSION_SECRET is not configured (>=32 chars)');
  return secret;
}

export type OidcFlowState = {
  state: string;
  nonce: string;
  verifier: string;
  redirectUri: string;
  createdAt: number;
};

const FLOW_MAX_AGE_MS = 10 * 60 * 1000;

export function newFlowState(redirectUri: string): OidcFlowState {
  return {
    state: randomBytes(16).toString('base64url'),
    nonce: randomBytes(16).toString('base64url'),
    verifier: makePkce().verifier,
    redirectUri,
    createdAt: Date.now(),
  };
}

// Cookie に載せる署名付き文字列。改ざん・流用（別ブラウザ）を防ぐ。
export function sealFlowState(flow: OidcFlowState): string {
  const secret = sessionSecret();
  const payload = Buffer.from(JSON.stringify(flow)).toString('base64url');
  return `${payload}.${hmac(secret, payload)}`;
}

export function unsealFlowState(sealed: string | undefined | null): OidcFlowState | null {
  if (!sealed) return null;
  const dot = sealed.lastIndexOf('.');
  if (dot <= 0) return null;
  const payload = sealed.slice(0, dot);
  const signature = sealed.slice(dot + 1);
  const secret = sessionSecret();
  const expected = Buffer.from(hmac(secret, payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  let parsed: OidcFlowState;
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as OidcFlowState;
  } catch {
    return null;
  }
  if (
    typeof parsed.state !== 'string' ||
    typeof parsed.nonce !== 'string' ||
    typeof parsed.verifier !== 'string' ||
    typeof parsed.redirectUri !== 'string' ||
    typeof parsed.createdAt !== 'number'
  ) {
    return null;
  }
  if (Date.now() - parsed.createdAt > FLOW_MAX_AGE_MS) return null;
  return parsed;
}

// ---- id_token 検証（RS256 のみ。JWKS は設定済み issuer の discovery から取得し、
// issuer / iss / aud 検証と併用する。取得先は discovery の jwks_uri に限定） ----

type Jwk = { kid?: string; kty?: string; n?: string; e?: string; use?: string };

async function verifyIdToken(idToken: string, nonce: string): Promise<Record<string, unknown>> {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new OidcVerificationError('Malformed id_token');
  const [headerPart, payloadPart, signaturePart] = parts;
  let header: Jwk & { alg?: string };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  } catch {
    throw new OidcVerificationError('Malformed id_token segments');
  }
  // 'none' や HMAC 等を拒否し、RS256 だけを許す。
  if (header.alg !== 'RS256') throw new OidcVerificationError(`Unsupported id_token alg: ${header.alg}`);
  if (typeof claims.nonce !== 'string' || claims.nonce !== nonce) {
    throw new OidcVerificationError('id_token nonce mismatch');
  }
  if (typeof claims.sub !== 'string' || !claims.sub) throw new OidcVerificationError('id_token missing sub');
  if (claims.iss !== issuer()) throw new OidcVerificationError('id_token issuer mismatch');
  if (claims.aud !== clientId()) throw new OidcVerificationError('id_token audience mismatch');
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || claims.exp <= nowSeconds) throw new OidcVerificationError('id_token expired');

  const jwksResponse = await fetch((await discoverOidc()).jwksUri, { cache: 'no-store' });
  if (!jwksResponse.ok) throw new OidcVerificationError('JWKS fetch failed');
  const jwks = (await jwksResponse.json()) as { keys?: Jwk[] };
  const jwk = jwks.keys?.find((key) => key.kid === header.kid && key.kty === 'RSA' && key.n && key.e);
  if (!jwk) throw new OidcVerificationError('Signing key not found in JWKS');
  const publicKey = createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e, use: 'sig', alg: 'RS256' }, format: 'jwk' });
  const verified = createVerify('RSA-SHA256')
    .update(Buffer.from(`${headerPart}.${payloadPart}`, 'utf8'))
    .verify(publicKey, Buffer.from(signaturePart, 'base64url'));
  if (!verified) throw new OidcVerificationError('id_token signature invalid');
  return claims;
}

export type OidcIdentity = {
  identifier: string; // preferred_username / email / sub のいずれか
  groups: string[] | undefined; // グループクレームが無い場合は undefined
};

// 認可コードをトークンに交換し、id_token を検証して身元を返す。
export async function exchangeCodeForIdentity(input: {
  code: string;
  flow: OidcFlowState;
}): Promise<OidcIdentity> {
  const discovery = await discoverOidc();
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientId(),
    code: input.code,
    redirect_uri: input.flow.redirectUri,
    code_verifier: input.flow.verifier,
  });
  const tokenResponse = await fetch(discovery.tokenEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
    cache: 'no-store',
  });
  if (!tokenResponse.ok) throw new OidcVerificationError(`Token endpoint failed (${tokenResponse.status})`);
  const tokens = (await tokenResponse.json()) as { id_token?: string };
  if (typeof tokens.id_token !== 'string') throw new OidcVerificationError('Response missing id_token');
  const claims = await verifyIdToken(tokens.id_token, input.flow.nonce);
  const identifier =
    (typeof claims.preferred_username === 'string' && claims.preferred_username) ||
    (typeof claims.email === 'string' && claims.email) ||
    (claims.sub as string);
  return { identifier, groups: sanitizeIdpGroups(claims[groupsClaimName()]) };
}
