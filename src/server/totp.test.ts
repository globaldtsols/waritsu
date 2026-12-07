import { describe, expect, it } from 'vitest';
import { base32Decode, generateTotpSecret, totpCode, totpUri, verifyTotpCode } from './totp';

// RFC 6238 付録 B の SHA-1 テストベクター。シークレットは ASCII "12345678901234567890"。
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const RFC_VECTORS: Array<[number, string]> = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
];

describe('totp', () => {
  it('RFC 6238 SHA-1 ベクターと一致する（6 桁丸め）', () => {
    for (const [unixSeconds, expected8] of RFC_VECTORS) {
      expect(totpCode(RFC_SECRET, unixSeconds * 1000)).toBe(expected8.slice(-6));
    }
  });

  it('検証は ±1 ステップ（30 秒）の窓を許容し、±2 ステップは拒否する', () => {
    const baseMs = 1111111111 * 1000; // ステップ境界の真ん中より確実な時刻
    const code = totpCode(RFC_SECRET, baseMs);
    expect(verifyTotpCode(RFC_SECRET, code, baseMs)).toBe(true);
    expect(verifyTotpCode(RFC_SECRET, code, baseMs + 30_000)).toBe(true);
    expect(verifyTotpCode(RFC_SECRET, code, baseMs - 30_000)).toBe(true);
    expect(verifyTotpCode(RFC_SECRET, code, baseMs + 60_000)).toBe(false);
    expect(verifyTotpCode(RFC_SECRET, code, baseMs - 60_000)).toBe(false);
  });

  it('誤コード・不正形式は false（fail-closed）', () => {
    const baseMs = 59 * 1000;
    expect(verifyTotpCode(RFC_SECRET, '000000', baseMs)).toBe(false);
    expect(verifyTotpCode(RFC_SECRET, '12345', baseMs)).toBe(false); // 5 桁
    expect(verifyTotpCode(RFC_SECRET, 'abcdef', baseMs)).toBe(false); // 数字以外
    expect(verifyTotpCode(RFC_SECRET, '', baseMs)).toBe(false);
  });

  it('不正 base32 シークレットは例外ではなく false を返す', () => {
    expect(verifyTotpCode('not-valid!!', '123456')).toBe(false);
    expect(verifyTotpCode('', '123456')).toBe(false);
    expect(() => base32Decode('')).toThrow();
    expect(() => base32Decode('01')).toThrow(); // 0/1 は base32 アルファベット外
  });

  it('base32 は小文字・空白・パディングを許容し、生成と往復する', () => {
    const lower = RFC_SECRET.toLowerCase();
    const messy = ` ${lower.slice(0, 16)} ${lower.slice(16)}== `;
    expect(base32Decode(messy).equals(base32Decode(RFC_SECRET))).toBe(true);
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(base32Decode(secret).length).toBe(20);
    const code = totpCode(secret);
    expect(verifyTotpCode(secret, code)).toBe(true);
  });

  it('totpUri は otpauth 形式でシークレットと登録パラメータを含む', () => {
    const uri = totpUri(RFC_SECRET, 'admin');
    expect(uri.startsWith('otpauth://totp/AgentStack:admin?')).toBe(true);
    expect(uri).toContain(`secret=${RFC_SECRET}`);
    expect(uri).toContain('algorithm=SHA1');
    expect(uri).toContain('digits=6');
    expect(uri).toContain('period=30');
  });
});
