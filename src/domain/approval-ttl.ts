// Issue #81（P12 実装追随）: Tool 実行承認の有効期限（分）。
// P12 決定: 既定 240 分（4 時間）、Agent 定義版ごとの上書き可
// （agent_definition_versions.approval_ttl_minutes・migration 014）。
// 正は DB（DEFAULT 240 + CHECK 1..1440）。本モジュールはコード側のフォールバック
// （旧行・NULL・不正値の COALESCE）と FI-L09d の単体テスト境界を提供する。
export const APPROVAL_TTL_DEFAULT_MINUTES = 240;
export const APPROVAL_TTL_MIN_MINUTES = 1;
export const APPROVAL_TTL_MAX_MINUTES = 1440;

// DB 値が NULL・非数値・範囲外・非整数のときは既定 240 分にフォールバックする。
export function resolveApprovalTtlMinutes(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < APPROVAL_TTL_MIN_MINUTES || parsed > APPROVAL_TTL_MAX_MINUTES) {
    return APPROVAL_TTL_DEFAULT_MINUTES;
  }
  return parsed;
}