// Issue #81（P12 実装追随）: FI-L09d の単体テスト。
// 承認有効期限は既定 240 分、Agent 定義版で上書き可能（1..1440 分）。
import { describe, expect, it } from 'vitest';
import { agentDefinitionSchema } from '../contracts/workflow';
import { APPROVAL_TTL_DEFAULT_MINUTES, APPROVAL_TTL_MAX_MINUTES, resolveApprovalTtlMinutes } from './approval-ttl';

describe('resolveApprovalTtlMinutes（FI-L09d: 既定値とフォールバック）', () => {
  it('DB 値が欠落・不正のときは既定 240 分にフォールバックする', () => {
    for (const value of [null, undefined, NaN, 0, -30, 1.5, 1441, 'abc', '30', true]) {
      expect(resolveApprovalTtlMinutes(value)).toBe(APPROVAL_TTL_DEFAULT_MINUTES);
    }
  });

  it('範囲内の整数分はそのまま使う（定義版での上書き）', () => {
    expect(resolveApprovalTtlMinutes(1)).toBe(1);
    expect(resolveApprovalTtlMinutes(30)).toBe(30);
    expect(resolveApprovalTtlMinutes(240)).toBe(240);
    expect(resolveApprovalTtlMinutes(APPROVAL_TTL_MAX_MINUTES)).toBe(1440);
  });
});

describe('agentDefinitionSchema.approvalTtlMinutes（定義版による上書きの契約）', () => {
  const base = { role: 'engineer' as const, instructions: 'デモ', model: 'mock-model-v1', maxToolCalls: 1 };

  it('未指定なら契約レベルでは既定を込まない（DB 列既定 240 が効く）', () => {
    expect(agentDefinitionSchema.parse(base).approvalTtlMinutes).toBeUndefined();
  });

  it('1..1440 の整数は受理する', () => {
    expect(agentDefinitionSchema.parse({ ...base, approvalTtlMinutes: 30 }).approvalTtlMinutes).toBe(30);
    expect(agentDefinitionSchema.parse({ ...base, approvalTtlMinutes: APPROVAL_TTL_MAX_MINUTES }).approvalTtlMinutes).toBe(1440);
  });

  it('範囲外・非整数は拒否する', () => {
    expect(agentDefinitionSchema.safeParse({ ...base, approvalTtlMinutes: 0 }).success).toBe(false);
    expect(agentDefinitionSchema.safeParse({ ...base, approvalTtlMinutes: 1441 }).success).toBe(false);
    expect(agentDefinitionSchema.safeParse({ ...base, approvalTtlMinutes: 1.5 }).success).toBe(false);
  });
});
