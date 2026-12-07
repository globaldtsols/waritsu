// Issue #116: 承認 TTL（approval_ttl_minutes）のワークスペース単位管理者設定。
// #69 Budget パターン踏襲: admin_settings テーブル（migration 013）の
// 'approval.ttl_minutes' に保存する。既定値 240 分は変更しない（#81 P12 承認値）。
// 実効 TTL の解決順序（PO/CTO 確認事項として Issue #116 に記録済み）:
//   1. admin_settings に行がある → その値（厳格検証。破損行は fail-fast）
//   2. 行がない → ピン中定義版の approval_ttl_minutes（#81。不正値は 240 へフォールバック）
// このモジュールは DB に接続しない（zod と ApiError のみ参照）。DB 読み書きは
// API ルートと worker がそれぞれ行い、純粋関数で解決ルールを共有する
// （budget-settings.ts と同方針）。
import { z } from 'zod';
import { ApiError } from './api';
import {
  APPROVAL_TTL_DEFAULT_MINUTES,
  APPROVAL_TTL_MAX_MINUTES,
  APPROVAL_TTL_MIN_MINUTES,
  resolveApprovalTtlMinutes,
} from '../domain/approval-ttl';

export const APPROVAL_TTL_SETTING_KEY = 'approval.ttl_minutes';

export const approvalTtlSettingsPatchSchema = z.object({
  approvalTtlMinutes: z.number().int().min(APPROVAL_TTL_MIN_MINUTES).max(APPROVAL_TTL_MAX_MINUTES),
});
export type ApprovalTtlSettingsPatch = z.infer<typeof approvalTtlSettingsPatchSchema>;

// DB 値の厳格検証。DB 直編集などの破損行は worker 起動時に fail-fast する
// （requireStoredBudgetJpy と同じ方針。正規の桁列のみ受け入れる）。
export function requireStoredApprovalTtlMinutes(value: string): number {
  // 先頭ゼロ（'045' 等）は許容する: Number 変換で同じ整数に正規化される。
  // 桁列以外の文字列（空文字列を含む）と範囲外値は従来どおり fail-fast する。
  const parsed = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isInteger(parsed) || parsed < APPROVAL_TTL_MIN_MINUTES || parsed > APPROVAL_TTL_MAX_MINUTES) {
    throw new Error(
      `admin_settings: ${APPROVAL_TTL_SETTING_KEY} must be an integer in ${APPROVAL_TTL_MIN_MINUTES}..${APPROVAL_TTL_MAX_MINUTES}, got '${value}'`,
    );
  }
  return parsed;
}

// 実効 TTL の解決（消費側 3 経路から呼ぶ）。ワークスペース設定行があればそれを優先し、
// なければピン中定義版の TTL（#81 の解決を据え置き。不正値は 240 分へフォールバック）。
export function resolveEffectiveApprovalTtlMinutes(storedValue: string | undefined, definitionValue: unknown): number {
  if (storedValue !== undefined) return requireStoredApprovalTtlMinutes(storedValue);
  return resolveApprovalTtlMinutes(definitionValue);
}

export type ApprovalTtlSettingsStatus = {
  minutes: number;
  source: 'database' | 'default';
  minMinutes: number;
  maxMinutes: number;
  defaultMinutes: number;
};

// 管理画面向けの状態。TTL は秘密値ではないため値をそのまま返す。
// source 'default' の minutes は定義版設定がない場合のフォールバック値（240）を示す。
export function describeApprovalTtlSettings(storedValue: string | undefined): ApprovalTtlSettingsStatus {
  return {
    minutes: storedValue === undefined ? APPROVAL_TTL_DEFAULT_MINUTES : requireStoredApprovalTtlMinutes(storedValue),
    source: storedValue === undefined ? 'default' : 'database',
    minMinutes: APPROVAL_TTL_MIN_MINUTES,
    maxMinutes: APPROVAL_TTL_MAX_MINUTES,
    defaultMinutes: APPROVAL_TTL_DEFAULT_MINUTES,
  };
}

// 管理画面パッチの検証（ルートから呼ぶ）。範囲外は 422。
export function validateApprovalTtlPatch(patch: ApprovalTtlSettingsPatch): number {
  if (!Number.isInteger(patch.approvalTtlMinutes)
    || patch.approvalTtlMinutes < APPROVAL_TTL_MIN_MINUTES
    || patch.approvalTtlMinutes > APPROVAL_TTL_MAX_MINUTES) {
    throw new ApiError(422, `approvalTtlMinutes must be an integer in ${APPROVAL_TTL_MIN_MINUTES}..${APPROVAL_TTL_MAX_MINUTES}`);
  }
  return patch.approvalTtlMinutes;
}
