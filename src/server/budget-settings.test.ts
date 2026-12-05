// Issue #69（P13 PO 承認 2026-11-30）: クラウド LLM 月次予算設定の純粋ロジックの単体テスト。
// DB には接続せず、既定値解決・破損行の fail-fast・パッチ検証を確認する。
import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import {
  BUDGET_SETTING_KEY,
  CLOUD_MONTHLY_BUDGET_DEFAULT_JPY,
  CLOUD_MONTHLY_BUDGET_MAX_JPY,
  budgetSettingsPatchSchema,
  describeBudgetSettings,
  requireStoredBudgetJpy,
  resolveCloudMonthlyBudgetJpy,
  validateBudgetPatch,
} from './budget-settings';

describe('BUDGET_SETTING_KEY', () => {
  it('uses the agreed admin_settings key', () => {
    expect(BUDGET_SETTING_KEY).toBe('budget.cloud_monthly_limit_jpy');
  });
});

describe('resolveCloudMonthlyBudgetJpy', () => {
  it('falls back to the 100,000 JPY default when unset (P13 approved value)', () => {
    expect(CLOUD_MONTHLY_BUDGET_DEFAULT_JPY).toBe(100_000);
    expect(resolveCloudMonthlyBudgetJpy(undefined)).toBe(100_000);
  });

  it('parses a stored integer value', () => {
    expect(resolveCloudMonthlyBudgetJpy('250000')).toBe(250_000);
  });

  it('fails fast on corrupt stored values', () => {
    expect(() => resolveCloudMonthlyBudgetJpy('not-a-number')).toThrow(/budget.cloud_monthly_limit_jpy/);
    expect(() => resolveCloudMonthlyBudgetJpy('1.5')).toThrow(/budget.cloud_monthly_limit_jpy/);
    expect(() => resolveCloudMonthlyBudgetJpy('0')).toThrow(/budget.cloud_monthly_limit_jpy/);
    expect(() => resolveCloudMonthlyBudgetJpy('-10')).toThrow(/budget.cloud_monthly_limit_jpy/);
    expect(() => resolveCloudMonthlyBudgetJpy('1e5')).toThrow(/budget.cloud_monthly_limit_jpy/);
    expect(() => resolveCloudMonthlyBudgetJpy(' 50000 ')).toThrow(/budget.cloud_monthly_limit_jpy/);
    expect(() => resolveCloudMonthlyBudgetJpy(String(CLOUD_MONTHLY_BUDGET_MAX_JPY + 1))).toThrow(/budget.cloud_monthly_limit_jpy/);
  });
});

describe('requireStoredBudgetJpy', () => {
  it('accepts the upper bound exactly', () => {
    expect(requireStoredBudgetJpy(String(CLOUD_MONTHLY_BUDGET_MAX_JPY))).toBe(CLOUD_MONTHLY_BUDGET_MAX_JPY);
  });
});

describe('budgetSettingsPatchSchema / validateBudgetPatch', () => {
  it('accepts a positive integer within the upper bound', () => {
    const parsed = budgetSettingsPatchSchema.parse({ cloudMonthlyLimitJpy: 50_000 });
    expect(validateBudgetPatch(parsed)).toBe(50_000);
  });

  it('rejects non-integers, zero, negatives, and above-bound values', () => {
    expect(budgetSettingsPatchSchema.safeParse({ cloudMonthlyLimitJpy: 0 }).success).toBe(false);
    expect(budgetSettingsPatchSchema.safeParse({ cloudMonthlyLimitJpy: -1 }).success).toBe(false);
    expect(budgetSettingsPatchSchema.safeParse({ cloudMonthlyLimitJpy: 1.5 }).success).toBe(false);
    expect(budgetSettingsPatchSchema.safeParse({ cloudMonthlyLimitJpy: '50000' }).success).toBe(false);
    expect(budgetSettingsPatchSchema.safeParse({}).success).toBe(false);
  });

  it('validateBudgetPatch rejects out-of-range values with 422', () => {
    expect(() => validateBudgetPatch({ cloudMonthlyLimitJpy: 0 })).toThrow(ApiError);
    expect(() => validateBudgetPatch({ cloudMonthlyLimitJpy: CLOUD_MONTHLY_BUDGET_MAX_JPY + 1 })).toThrow(ApiError);
    try {
      validateBudgetPatch({ cloudMonthlyLimitJpy: 0 });
    } catch (error) {
      expect((error as ApiError).status).toBe(422);
    }
  });
});

describe('describeBudgetSettings', () => {
  it('reports source default when unset and database when stored', () => {
    expect(describeBudgetSettings(undefined)).toEqual({
      limitJpy: 100_000,
      source: 'default',
      maxJpy: CLOUD_MONTHLY_BUDGET_MAX_JPY,
      defaultJpy: 100_000,
    });
    expect(describeBudgetSettings('12345').limitJpy).toBe(12_345);
    expect(describeBudgetSettings('12345').source).toBe('database');
  });

  it('propagates fail-fast for corrupt stored values', () => {
    expect(() => describeBudgetSettings('abc')).toThrow(/budget.cloud_monthly_limit_jpy/);
  });
});
