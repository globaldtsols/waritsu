import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { base32Decode, verifyTotpCode } from './totp';

export type LocalActor = {
  id: string;
  role: 'operator' | 'approver';
  /** IdP トークンのグループクレームがある場合のみ設定（#48）。クレーム自体が無い場合は undefined。 */
  idpGroups?: string[];
};

export class AuthenticationError extends Error {}

export const SESSION_COOKIE_NAME = 'agentstack_session';
const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const TOKEN_PREFIX = 'as1';

// ---- ローカル管理者アカウント（#106: IdP 障害時の緊急ログイン・break-glass） ----
// IdP が使用できない状況での単独ログインを想定する正式な緊急経路。
// 平常時は AGENTSTACK_EMERGENCY_LOGIN_ENABLED を無効（未設定）にし、fail-closed を保つ。
// パスワードはハッシュのみ保持する。生成: npm run auth:generate

const SCRYPT_COST = 16384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELISM = 1;
const SCRYPT_KEY_LENGTH = 32;

export function adminUsername(): string {
  return process.env.AGENTSTACK_ADMIN_USERNAME?.trim() || 'admin';
}

export function adminAccountConfigured(): boolean {
  return Boolean(process.env.AGENTSTACK_ADMIN_PASSWORD_HASH?.trim());
}

// #85（PO 決定④: MFA 必須）: カスタム認証の TOTP シークレット（base32）。
// 未設定・不正なシークレットは「未設定」として扱い、緊急ログインを 503 で拒否する（fail-closed）。
export function adminTotpSecret(): string | undefined {
  const secret = process.env.AGENTSTACK_ADMIN_TOTP_SECRET?.trim();
  return secret || undefined;
}

export function adminMfaConfigured(): boolean {
  const secret = adminTotpSecret();
  if (!secret) return false;
  try {
    // 形式検証に加え、エントロピー下限（20 バイト = 160 ビット）を要求する。
    // 'AAAA' のような数文字のシークレットを「設定済み」と誤認しないため（fail-closed）。
    if (base32Decode(secret).length < 20) return false;
    return true;
  } catch {
    return false;
  }
}

// #85: 管理者アカウントの TOTP コード検証。シークレット未設定・不正時は false（fail-closed）。
export function verifyTotpCodeForAdmin(code: string): boolean {
  const secret = adminTotpSecret();
  if (!secret) return false;
  return verifyTotpCode(secret, code);
}

/**
 * 緊急ログイン（break-glass）の有効フラグ（#106）。
 * 'true'（前後空白無視・大文字小文字を区別しない）のときのみ有効。未設定は無効（fail-closed）。
 * このフラグは新規ログインのゲートにのみ作用し、発行済みセッションには影響しない。
 */
export function emergencyLoginEnabled(): boolean {
  return process.env.AGENTSTACK_EMERGENCY_LOGIN_ENABLED?.trim().toLowerCase() === 'true';
}

export function hashAdminPassword(password: string, salt = randomBytes(16).toString('hex')): string {
  const derived = scryptSync(password, salt, SCRYPT_KEY_LENGTH, {
    N: SCRYPT_COST,
    r: SCRYPT_BLOCK_SIZE,
    p: SCRYPT_PARALLELISM,
  });
  return [
    'scrypt',
    String(SCRYPT_COST),
    String(SCRYPT_BLOCK_SIZE),
    String(SCRYPT_PARALLELISM),
    salt,
    derived.toString('hex'),
  ].join('$');
}

export function verifyAdminPassword(password: string): boolean {
  const stored = process.env.AGENTSTACK_ADMIN_PASSWORD_HASH?.trim();
  if (!stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, costText, blockSizeText, parallelismText, salt, hashHex] = parts;
  const expected = Buffer.from(hashHex, 'hex');
  let derived: Buffer;
  try {
    derived = scryptSync(password, salt, expected.length, {
      N: Number(costText),
      r: Number(blockSizeText),
      p: Number(parallelismText),
    });
  } catch {
    return false;
  }
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export function verifyAdminCredentials(username: string, password: string): boolean {
  const expectedUser = Buffer.from(adminUsername());
  const givenUser = Buffer.from(username);
  const userMatches =
    expectedUser.length === givenUser.length && timingSafeEqual(expectedUser, givenUser);
  // 時間差でユーザー名の正誤を漏らさないため、ユーザー名不一致でもハッシュ検証を行う。
  const passwordMatches = verifyAdminPassword(password);
  return userMatches && passwordMatches;
}

export function adminActor(username = adminUsername()): LocalActor {
  return { id: `admin:${username}`, role: 'approver' };
}

// ---- セッショントークン（署名付き Cookie・StateManager 不使用） ----

function sessionSecret(): string | undefined {
  const secret = process.env.AGENTSTACK_SESSION_SECRET?.trim();
  return secret && secret.length >= 32 ? secret : undefined;
}

export function sessionConfigured(): boolean {
  return sessionSecret() !== undefined;
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export type IssuedSession = { token: string; sid: string; expiresAt: number };

// #85: ランダム sid 付きトークンを発行し、レジストリ登録に必要な情報を返す。
// ログイン経路（緊急・OIDC）は sid を auth_sessions に登録し、登録失敗時は
// ログイン失敗として扱う（fail-closed: 失効管理の裏取りができないセッションを許可しない）。
export function issueSession(actor: LocalActor, maxAgeMs = SESSION_MAX_AGE_MS): IssuedSession {
  const secret = sessionSecret();
  if (!secret) throw new AuthenticationError('AGENTSTACK_SESSION_SECRET is not configured');
  const sid = randomBytes(16).toString('hex');
  const expiresAt = Date.now() + maxAgeMs;
  const payloadObject: Record<string, unknown> = { uid: actor.id, role: actor.role, exp: expiresAt, sid };
  if (actor.idpGroups !== undefined) payloadObject.g = actor.idpGroups;
  const payload = Buffer.from(JSON.stringify(payloadObject)).toString('base64url');
  return { token: `${TOKEN_PREFIX}.${payload}.${sign(payload, secret)}`, sid, expiresAt };
}

export function signSession(actor: LocalActor, maxAgeMs = SESSION_MAX_AGE_MS): string {
  return issueSession(actor, maxAgeMs).token;
}

export type SessionTokenDetails = {
  actor: LocalActor;
  /** #85: トークン内のレジストリ sid。 legacy トークンでは undefined。 */
  sid: string | undefined;
  expiresAt: number;
};

// 署名・期限・role・ペイロード形の完全検証。sid（#85）が有れば返す。
// 呼び出し側: proxy は sid を持たないトークンを失効扱い（fail-closed）、各ルートは actor のみを使う。
export function sessionTokenDetails(token: string | undefined | null): SessionTokenDetails | null {
  if (!token) return null;
  const secret = sessionSecret();
  if (!secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) return null;
  const [, payload, signature] = parts;
  const expected = Buffer.from(sign(payload, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const record = parsed as { uid?: unknown; role?: unknown; exp?: unknown; g?: unknown; sid?: unknown };
  if (typeof record.uid !== 'string' || typeof record.exp !== 'number' || record.exp <= Date.now()) return null;
  if (record.role !== 'operator' && record.role !== 'approver') return null;
  const actor: LocalActor = { id: record.uid, role: record.role };
  if (record.g !== undefined) {
    // 署名は通っているが、ペイロードの形は検証する（旧バージョンや改ざん前の値でも弾く）。
    if (!Array.isArray(record.g) || record.g.length > MAX_IDP_GROUPS) return null;
    let totalBytes = 0;
    for (const group of record.g) {
      if (typeof group !== 'string' || group.length === 0 || group.length > MAX_IDP_GROUP_LENGTH) return null;
      totalBytes += Buffer.byteLength(group);
    }
    // 総バイト数が予算を超えるトークンは拒否する（発行時の truncate と二重の担保）。
    if (totalBytes > MAX_IDP_GROUPS_TOTAL_BYTES) return null;
    actor.idpGroups = record.g as string[];
  }
  const sid = typeof record.sid === 'string' && /^[0-9a-f]{32}$/.test(record.sid) ? record.sid : undefined;
  return { actor, sid, expiresAt: record.exp };
}

export function verifySessionToken(token: string | undefined | null): LocalActor | null {
  return sessionTokenDetails(token)?.actor ?? null;
}

// グループクレームの上限（#48）。値は llm-permissions.ts（sanitizeIdpGroups）も共有する。
// 'g' クレームはセッション Cookie に保持するため、総バイト数をブラウザの
// per-Cookie 上限（約 4KB）に収まる予算で抑える。超過は発行時に truncate され、
// 検証側でも拒否する（cookie 破棄によるサイレントなログイン失敗を防ぐ）。
export const MAX_IDP_GROUPS = 50;
export const MAX_IDP_GROUP_LENGTH = 256;
export const MAX_IDP_GROUPS_TOTAL_BYTES = 2048;

export function cookieValueOf(request: Request, name: string): string | undefined {
  return request.headers
    .get('cookie')
    ?.split(';')
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

export function sessionCookie(token: string, maxAgeMs = SESSION_MAX_AGE_MS): string {
  const maxAgeSeconds = Math.max(0, Math.floor(maxAgeMs / 1000));
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return [
    `${SESSION_COOKIE_NAME}=${token}`,
    `Path=/`,
    `HttpOnly`,
    `SameSite=Lax`,
    `Max-Age=${maxAgeSeconds}`,
  ].join('; ') + secure;
}

export function clearedSessionCookie(): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` + secure;
}

// ---- ログイン試行の制限（あけ込み対策の最低限のレート制限） ----

type ThrottleRecord = { failures: number; windowStart: number; blockedUntil: number };
const loginThrottle = new Map<string, ThrottleRecord>();
const MAX_LOGIN_FAILURES = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_BLOCK_MS = 15 * 60 * 1000;

export function loginAttemptAllowed(key: string, now = Date.now()): { allowed: boolean; retryAfterMs: number } {
  const record = loginThrottle.get(key);
  if (!record) return { allowed: true, retryAfterMs: 0 };
  if (record.blockedUntil > now) return { allowed: false, retryAfterMs: record.blockedUntil - now };
  // 解錠済み、あるいは計測ウィンドウを過ぎたら数え直し。
  if ((record.blockedUntil > 0 && record.blockedUntil <= now) || now - record.windowStart > LOGIN_WINDOW_MS) {
    loginThrottle.delete(key);
  }
  return { allowed: true, retryAfterMs: 0 };
}

export function recordLoginFailure(key: string, now = Date.now()): void {
  const previous = loginThrottle.get(key);
  const inWindow = previous !== undefined && now - previous.windowStart <= LOGIN_WINDOW_MS;
  const windowStart = inWindow ? previous.windowStart : now;
  const failures = (inWindow ? previous.failures : 0) + 1;
  const blockedUntil = failures >= MAX_LOGIN_FAILURES ? now + LOGIN_BLOCK_MS : 0;
  loginThrottle.set(key, { failures, windowStart, blockedUntil });
}

export function clearLoginThrottle(key?: string): void {
  if (key) loginThrottle.delete(key);
  else loginThrottle.clear();
}

export function mockAuthEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.MOCK_AUTH_ENABLED === 'true';
}

/**
 * リクエストごとの本人特定。優先順:
 *  1. 有効なセッション Cookie（OIDC ログイン／緊急ログインで発行）
 *  2. 開発・テスト専用のモック認証（production では不可）
 * いずれでもない場合は AuthenticationError（全 API で fail-closed）。
 */
export function getLocalActor(request: Request): LocalActor {
  const actor = verifySessionToken(cookieValueOf(request, SESSION_COOKIE_NAME));
  if (actor) return actor;
  if (mockAuthEnabled()) return { id: 'local-developer', role: 'approver' };
  throw new AuthenticationError('A valid session is required');
}

/** Server Component 用に Cookie 値から本人特定（モック認証は適用しない）。 */
export function actorFromSessionCookieValue(value: string | undefined): LocalActor | null {
  return verifySessionToken(value);
}
