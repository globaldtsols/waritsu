// Issue #69（P13 PO 承認 2026-11-30）: クラウド LLM 月次予算の管理者設定。
// 予算はワークスペース単位（既定 100,000 円）、集計窓は UTC 暦月。
// admin_settings テーブル（migration 013）の 'budget.cloud_monthly_limit_jpy' に保存する。
// このモジュールは DB に接続しない（zod と ApiError のみ参照）。DB 読み書きは
// API ルートと worker がそれぞれ行い、純粋関数で解決ルールを共有する（admin-settings.ts と同方針）。
import { z } from 'zod';
import { ApiError } from './api';

export const BUDGET_SETTING_KEY = 'budget.cloud_monthly_limit_jpy';

// P13 承認値（design.md §7 2026-11-30）: クラウド月次予算の既定 100,000 円/ワークスペース。
export const CLOUD_MONTHLY_BUDGET_DEFAULT_JPY = 100_000;

// 管理画面からの入力上限。想定を超える桁外れ値の保存を防ぐ（正当な運用で
// 1 億円を超える月次予算を Needed と判断する場合は別 Issue で上限見直しを行う）。
export const CLOUD_MONTHLY_BUDGET_MAX_JPY = 100_000_000;

export const budgetSettingsPatchSchema = z.object({
  cloudMonthlyLimitJpy: z.number().int().min(1).max(CLOUD_MONTHLY_BUDGET_MAX_JPY),
});
export type BudgetSettingsPatch = z.infer<typeof budgetSettingsPatchSchema>;

// DB 値の厳格検証。DB 直編集などの破損行は worker 起動/強制時に fail-fast する
// （admin-settings.ts の requireStoredTimeoutMs と同じ方針）。
export function requireStoredBudgetJpy(value: string): number {
  // 正規の桁列のみ受け入れる（Number は '1e5' 等を通過させるため、UI/API と同じ厳格さで守る）。
  const parsed = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > CLOUD_MONTHLY_BUDGET_MAX_JPY) {
    throw new Error(
      `admin_settings: ${BUDGET_SETTING_KEY} must be an integer in 1..${CLOUD_MONTHLY_BUDGET_MAX_JPY}, got '${value}'`,
    );
  }
  return parsed;
}

// admin_settings 行から予算設定を解決する。行なしは既定値、破損行は例外（fail-fast）。
export function resolveCloudMonthlyBudgetJpy(storedValue: string | undefined): number {
  if (storedValue === undefined) return CLOUD_MONTHLY_BUDGET_DEFAULT_JPY;
  return requireStoredBudgetJpy(storedValue);
}

export type BudgetSettingsStatus = {
  limitJpy: number;
  source: 'database' | 'default';
  maxJpy: number;
  defaultJpy: number;
};

// 管理画面向けの状態。予算は秘密値ではないため値をそのまま返す。
export function describeBudgetSettings(storedValue: string | undefined): BudgetSettingsStatus {
  return {
    limitJpy: resolveCloudMonthlyBudgetJpy(storedValue),
    source: storedValue === undefined ? 'default' : 'database',
    maxJpy: CLOUD_MONTHLY_BUDGET_MAX_JPY,
    defaultJpy: CLOUD_MONTHLY_BUDGET_DEFAULT_JPY,
  };
}

// 管理画面パッチの検証（ルートから呼ぶ）。範囲外は 422。
export function validateBudgetPatch(patch: BudgetSettingsPatch): number {
  if (!Number.isInteger(patch.cloudMonthlyLimitJpy) || patch.cloudMonthlyLimitJpy < 1 || patch.cloudMonthlyLimitJpy > CLOUD_MONTHLY_BUDGET_MAX_JPY) {
    throw new ApiError(422, `cloudMonthlyLimitJpy must be an integer in 1..${CLOUD_MONTHLY_BUDGET_MAX_JPY}`);
  }
  return patch.cloudMonthlyLimitJpy;
}
