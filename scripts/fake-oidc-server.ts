import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

// Issue #48 Phase 1: E2E 用の偽 OIDC IdP（Entra ID 想定）。テスト専用・ローカル限定。
//
// 動作:
//   - /.well-known/openid-configuration / /jwks / /authorize / /token を提供（RS256 のみ）。
//   - /authorize はブラウザ Cookie から偽の身元を作る:
//       fake_upn    … preferred_username / sub の元（無いと 400）
//       fake_groups … カンマ区切り。Cookie が無いと id_token に groups クレームを載せない。
//   - PKCE (S256) を /token で検証する。
//
// 本番用途・実際の認証提供任何ではない。E2E の webServer としてのみ起動する。

const PORT = Number(process.env.FAKE_OIDC_PORT ?? '3200');
const HOST = '127.0.0.1';
const ISSUER = `http://${HOST}:${PORT}`;
const CLIENT_ID = process.env.FAKE_OIDC_CLIENT_ID ?? 'agentstack-e2e';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KID = 'fake-oidc-key-1';
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: KID, use: 'sig', alg: 'RS256' } as Record<string, string>;

type AuthCode = {
  nonce: string;
  upn: string;
  groups: string[] | undefined;
  challenge: string;
  expiresAt: number;
};
const codes = new Map<string, AuthCode>();

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(payload);
}

function cookieHeader(req: IncomingMessage): Map<string, string> {
  const cookies = new Map<string, string>();
  for (const pair of (req.headers.cookie ?? '').split(';')) {
    const eq = pair.indexOf('=');
    if (eq > 0) cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
  return cookies;
}

function b64url(value: Buffer | string): string {
  return Buffer.from(value).toString('base64url');
}

function handle(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? '/', ISSUER);

  if (req.method === 'GET' && url.pathname === '/.well-known/openid-configuration') {
    sendJson(res, 200, {
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/authorize`,
      token_endpoint: `${ISSUER}/token`,
      jwks_uri: `${ISSUER}/jwks`,
      response_types_supported: ['code'],
      id_token_signing_alg_values_supported: ['RS256'],
      scopes_supported: ['openid', 'profile', 'email'],
      grant_types_supported: ['authorization_code'],
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/jwks') {
    sendJson(res, 200, { keys: [jwk] });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/authorize') {
    const clientId = url.searchParams.get('client_id');
    const redirectUri = url.searchParams.get('redirect_uri');
    const state = url.searchParams.get('state');
    const nonce = url.searchParams.get('nonce');
    const challenge = url.searchParams.get('code_challenge');
    const method = url.searchParams.get('code_challenge_method');
    if (clientId !== CLIENT_ID || !redirectUri || !state || !nonce || !challenge) {
      sendJson(res, 400, { error: 'invalid_request' });
      return;
    }
    if (method !== 'S256') {
      sendJson(res, 400, { error: 'invalid_request: code_challenge_method must be S256' });
      return;
    }
    const cookies = cookieHeader(req);
    const upn = cookies.get('fake_upn');
    if (!upn) {
      // E2E が身元を注入していない。明示的に失敗させて誤って成功しないようにする。
      sendJson(res, 400, { error: 'login_required: fake_upn cookie is not set' });
      return;
    }
    const groupsCookie = cookies.get('fake_groups');
    const groups = groupsCookie === undefined ? undefined : groupsCookie.split(',').map((g) => g.trim()).filter(Boolean);
    const code = randomBytes(24).toString('hex');
    codes.set(code, { nonce, upn, groups, challenge, expiresAt: Date.now() + 5 * 60 * 1000 });
    const target = new URL(redirectUri);
    target.searchParams.set('code', code);
    target.searchParams.set('state', state);
    res.writeHead(302, { location: target.toString(), 'cache-control': 'no-store' });
    res.end();
    return;
  }

  if (req.method === 'POST' && url.pathname === '/token') {
    void (async () => {
      const form = new URLSearchParams(await collectBody(req));
      const grantType = form.get('grant_type');
      const clientId = form.get('client_id');
      const code = form.get('code') ?? '';
      const verifier = form.get('code_verifier') ?? '';
      const redirectUri = form.get('redirect_uri');
      const entry = codes.get(code);
      if (grantType !== 'authorization_code' || clientId !== CLIENT_ID || !redirectUri) {
        sendJson(res, 400, { error: 'invalid_request' });
        return;
      }
      if (!entry || entry.expiresAt < Date.now() || !verifier) {
        codes.delete(code);
        sendJson(res, 400, { error: 'invalid_grant' });
        return;
      }
      codes.delete(code);
      if (createHash('sha256').update(verifier).digest('base64url') !== entry.challenge) {
        sendJson(res, 400, { error: 'invalid_grant: PKCE verification failed' });
        return;
      }
      const now = Math.floor(Date.now() / 1000);
      const claims: Record<string, unknown> = {
        iss: ISSUER,
        aud: clientId,
        sub: `fake-sub-${entry.upn}`,
        exp: now + 600,
        iat: now,
        nonce: entry.nonce,
        preferred_username: entry.upn,
      };
      if (entry.groups !== undefined) claims.groups = entry.groups;
      const header = b64url(JSON.stringify({ alg: 'RS256', kid: KID, typ: 'JWT' }));
      const payload = b64url(JSON.stringify(claims));
      const signature = b64url(sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey));
      sendJson(res, 200, {
        id_token: `${header}.${payload}.${signature}`,
        token_type: 'Bearer',
        expires_in: 600,
      });
    })().catch((error) => {
      console.error('[fake-oidc] token endpoint failed', error);
      if (!res.headersSent) sendJson(res, 500, { error: 'server_error' });
      else res.end();
    });
    return;
  }

  sendJson(res, 404, { error: 'not_found' });
}

async function collectBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

const server = createServer((req, res) => {
  try {
    handle(req, res);
  } catch (error) {
    console.error('[fake-oidc] handler failed', error);
    if (!res.headersSent) sendJson(res, 500, { error: 'server_error' });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[fake-oidc] listening on ${ISSUER} (test-only fake IdP for E2E)`);
});
