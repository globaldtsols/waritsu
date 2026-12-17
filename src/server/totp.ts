// Issue #85: カスタム認証（ローカル管理者）用 TOTP（RFC 6238 / RFC 4226）。
// PO 決定: MFA は必須（AGENTSTACK_ADMIN_TOTP_SECRET 未設定ならログイン不可 = 503）。
// 新規依存なし: SHA1・30 秒ステップ・6 桁・許容窓 ±1 ステップ。
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_DIGITS = 6;
const TOTP_PERIOD_MS = 30_000;
const TOTP_WINDOW = 1;

function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function generateTotpSecret(byteLength = 20): string {
  return base32Encode(randomBytes(byteLength));
}

export function base32Decode(secret: string): Buffer {
  const cleaned = secret.trim().replace(/[\s=-]/g, '').toUpperCase();
  if (cleaned.length === 0) throw new Error('TOTP secret is empty');
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of cleaned) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error('TOTP secret contains invalid base32 characters');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function hotpCode(key: Buffer, counter: number): string {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', key).update(buffer).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codePoint =
    ((hmac[offset] & 0x7f) << 24) |
    (hmac[offset + 1] << 16) |
    (hmac[offset + 2] << 8) |
    hmac[offset + 3];
  return String(codePoint % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

export function totpCode(secretBase32: string, atMs: number = Date.now()): string {
  return hotpCode(base32Decode(secretBase32), Math.floor(atMs / TOTP_PERIOD_MS));
}

// 窓（±1 ステップ）内どれかと一致すれば true。シークレット不正・形式不正は false（fail-closed）。
export function verifyTotpCode(secretBase32: string, code: string, atMs: number = Date.now()): boolean {
  if (!/^\d{6}$/.test(code.trim())) return false;
  let key: Buffer;
  try {
    key = base32Decode(secretBase32);
  } catch {
    return false;
  }
  const counter = Math.floor(atMs / TOTP_PERIOD_MS);
  const candidate = Buffer.from(code.trim().padStart(TOTP_DIGITS, '0'));
  for (let step = -TOTP_WINDOW; step <= TOTP_WINDOW; step += 1) {
    const expected = Buffer.from(hotpCode(key, counter + step));
    if (expected.length === candidate.length && timingSafeEqual(expected, candidate)) return true;
  }
  return false;
}

// 認証アプリ登録用 URI（auth:generate 出力・runbook 手順で使用）。
// issuer は表示ラベル（#137: 改称フォローアップで「Waritsu」に統一）。RFC 6238 の
// 検証はシークレットのみに依存するため、旧 issuer「AgentStack」で登録済みの
// エントリは引き続き有効。
export function totpUri(secretBase32: string, account: string, issuer = 'Waritsu'): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD_MS / 1000}`;
}
