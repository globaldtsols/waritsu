// Issue #81（P12 実装追随）: Tool 実行承認の有効期限（分）。
// P12 決定: 既定 240 分（4 時間）、Agent 定義版ごとの上書き可
// （agent_definition_versions.approval_ttl_minutes・migration 014）。
// 正は DB（DEFAULT 240 + CHECK 1..1440）。本モジュールはコード側のフォールバック
// （旧行・NULL・不正値の COALESCE）と FI-L09d の単体テスト境界を提供する。
export const APPROVAL_TTL_DEFAULT_MINUTES = 240;
export const APPROVAL_TTL_MIN_MINUTES = 1;
export const APPROVAL_TTL_MAX_MINUTES = 1440;

// DB 値が数値でない・NULL・範囲外・非整数のときは既定 240 分にフォールバックする。
// 文字列などの型変換（Number('30') 等）は契約外（pg は INTEGER 列を number で返す）
// として不正値扱いにする（escalation レビュー対応）。
export function resolveApprovalTtlMinutes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value)
    || value < APPROVAL_TTL_MIN_MINUTES || value > APPROVAL_TTL_MAX_MINUTES) {
    return APPROVAL_TTL_DEFAULT_MINUTES;
  }
  return value;
}
