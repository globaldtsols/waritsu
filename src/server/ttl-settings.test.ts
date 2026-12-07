// Issue #116: 承認 TTL ワークスペース設定の純粋ロジックの単体テスト。
// DB には接続せず、設定キー・既定値解決・破損行の fail-fast・パッチ検証・
// 定義版 TTL との優先順位を確認する（budget-settings.test.ts と同方針）。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import {
  APPROVAL_TTL_DEFAULT_MINUTES,
  APPROVAL_TTL_MAX_MINUTES,
  APPROVAL_TTL_MIN_MINUTES,
} from '../domain/approval-ttl';
import {
  APPROVAL_TTL_SETTING_KEY,
  approvalTtlSettingsPatchSchema,
  describeApprovalTtlSettings,
  requireStoredApprovalTtlMinutes,
  resolveEffectiveApprovalTtlMinutes,
  validateApprovalTtlPatch,
} from './ttl-settings';

describe('APPROVAL_TTL_SETTING_KEY', () => {
  it('uses the agreed admin_settings key', () => {
    expect(APPROVAL_TTL_SETTING_KEY).toBe('approval.ttl_minutes');
  });
});

describe('resolveEffectiveApprovalTtlMinutes', () => {
  it('keeps the 240-minute default when neither override nor definition value is usable (#81 approved value)', () => {
    expect(APPROVAL_TTL_DEFAULT_MINUTES).toBe(240);
    expect(resolveEffectiveApprovalTtlMinutes(undefined, undefined)).toBe(240);
    expect(resolveEffectiveApprovalTtlMinutes(undefined, null)).toBe(240);
  });

  it('falls back to the pinned definition TTL when the workspace setting is unset (#81)', () => {
    expect(resolveEffectiveApprovalTtlMinutes(undefined, 30)).toBe(30);
    expect(resolveEffectiveApprovalTtlMinutes(undefined, APPROVAL_TTL_MAX_MINUTES)).toBe(APPROVAL_TTL_MAX_MINUTES);
    // 定義版の不正値は #81 のフォールバック（240）に従う。
    expect(resolveEffectiveApprovalTtlMinutes(undefined, 0)).toBe(240);
    expect(resolveEffectiveApprovalTtlMinutes(undefined, '30')).toBe(240);
  });

  it('prefers the workspace override over the pinned definition TTL', () => {
    expect(resolveEffectiveApprovalTtlMinutes('45', 240)).toBe(45);
    expect(resolveEffectiveApprovalTtlMinutes('1', 1440)).toBe(1);
    expect(resolveEffectiveApprovalTtlMinutes(String(APPROVAL_TTL_MAX_MINUTES), 1)).toBe(APPROVAL_TTL_MAX_MINUTES);
  });

  it('fails fast on corrupt workspace override rows instead of silently falling back', () => {
    expect(() => resolveEffectiveApprovalTtlMinutes('not-a-number', 240)).toThrow(/approval\.ttl_minutes/);
    expect(() => resolveEffectiveApprovalTtlMinutes('1.5', 240)).toThrow(/approval\.ttl_minutes/);
    expect(() => resolveEffectiveApprovalTtlMinutes('0', 240)).toThrow(/approval\.ttl_minutes/);
    expect(() => resolveEffectiveApprovalTtlMinutes('-10', 240)).toThrow(/approval\.ttl_minutes/);
    expect(() => resolveEffectiveApprovalTtlMinutes('1e3', 240)).toThrow(/approval\.ttl_minutes/);
    expect(() => resolveEffectiveApprovalTtlMinutes(' 45 ', 240)).toThrow(/approval\.ttl_minutes/);
    expect(() => resolveEffectiveApprovalTtlMinutes(String(APPROVAL_TTL_MAX_MINUTES + 1), 240)).toThrow(/approval\.ttl_minutes/);
    // 行あり×空値も破損行として fail-fast する（「行なし＝定義版フォールバック」と混同しない）。
    expect(() => resolveEffectiveApprovalTtlMinutes('', 240)).toThrow(/approval\.ttl_minutes/);
  });
});

describe('requireStoredApprovalTtlMinutes', () => {
  it('accepts the bounds exactly', () => {
    expect(requireStoredApprovalTtlMinutes(String(APPROVAL_TTL_MIN_MINUTES))).toBe(APPROVAL_TTL_MIN_MINUTES);
    expect(requireStoredApprovalTtlMinutes(String(APPROVAL_TTL_MAX_MINUTES))).toBe(APPROVAL_TTL_MAX_MINUTES);
  });
});

describe('approvalTtlSettingsPatchSchema / validateApprovalTtlPatch', () => {
  it('accepts an integer within the approved bounds', () => {
    const parsed = approvalTtlSettingsPatchSchema.parse({ approvalTtlMinutes: 60 });
    expect(validateApprovalTtlPatch(parsed)).toBe(60);
  });

  it('rejects non-integers, out-of-range values, and missing fields', () => {
    expect(approvalTtlSettingsPatchSchema.safeParse({ approvalTtlMinutes: 0 }).success).toBe(false);
    expect(approvalTtlSettingsPatchSchema.safeParse({ approvalTtlMinutes: APPROVAL_TTL_MAX_MINUTES + 1 }).success).toBe(false);
    expect(approvalTtlSettingsPatchSchema.safeParse({ approvalTtlMinutes: 30.5 }).success).toBe(false);
    expect(approvalTtlSettingsPatchSchema.safeParse({ approvalTtlMinutes: '30' }).success).toBe(false);
    expect(approvalTtlSettingsPatchSchema.safeParse({}).success).toBe(false);
  });

  it('validateApprovalTtlPatch rejects out-of-range values with 422', () => {
    expect(() => validateApprovalTtlPatch({ approvalTtlMinutes: 0 })).toThrow(ApiError);
    expect(() => validateApprovalTtlPatch({ approvalTtlMinutes: APPROVAL_TTL_MAX_MINUTES + 1 })).toThrow(ApiError);
    try {
      validateApprovalTtlPatch({ approvalTtlMinutes: 0 });
    } catch (error) {
      expect((error as ApiError).status).toBe(422);
    }
  });
});

describe('describeApprovalTtlSettings', () => {
  it('reports source default when unset and database when stored', () => {
    expect(describeApprovalTtlSettings(undefined)).toEqual({
      minutes: 240,
      source: 'default',
      minMinutes: APPROVAL_TTL_MIN_MINUTES,
      maxMinutes: APPROVAL_TTL_MAX_MINUTES,
      defaultMinutes: 240,
    });
    expect(describeApprovalTtlSettings('45')).toEqual({
      minutes: 45,
      source: 'database',
      minMinutes: APPROVAL_TTL_MIN_MINUTES,
      maxMinutes: APPROVAL_TTL_MAX_MINUTES,
      defaultMinutes: 240,
    });
  });

  it('propagates fail-fast for corrupt stored values', () => {
    expect(() => describeApprovalTtlSettings('abc')).toThrow(/approval\.ttl_minutes/);
  });
});

describe('TTL consumer wiring (contract guard)', () => {
  // 実効 TTL は消費側 3 経路が resolveEffectiveApprovalTtlMinutes で解決し、
  // worker は起動時に requireStoredApprovalTtlMinutes で破損行を fail-fast 検証する。
  // 消費経路の追加時はこのテストも更新し、解決ルールの取りこぼしを防ぐ（Issue #116）。
  const consumers = [
    'src/domain/tool-proposal.ts',
    'src/app/api/v1/interactions/[id]/decisions/route.ts',
    'src/app/api/v1/sessions/[id]/child-agents/route.ts',
  ];

  it.each(consumers)('%s resolves the stored TTL via the shared resolver', (file) => {
    expect(readFileSync(file, 'utf8')).toContain('resolveEffectiveApprovalTtlMinutes');
  });

  it('worker fails fast on corrupt stored rows at startup', () => {
    expect(readFileSync('worker/index.ts', 'utf8')).toContain('requireStoredApprovalTtlMinutes');
  });
});
