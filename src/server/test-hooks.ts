// Issue #36 Tier0（設計 §9 / B5）: テスト専用フック env の中央ゲート。
//
// 原則:
//  - 発火は AGENTSTACK_ENABLE_TEST_HOOKS=1 のときだけ。ゲート無く AGENTSTACK_*_TEST_* が
//    設定されていれば「無視」ではなく起動時 throw（fail-closed、誤本番起動を拒否）。
//  - ゲート有効でも NODE_ENV=production では起動拒否。
//  - ゲート有効の Strata BASE_URL は loopback のみ（外部へのフォールト注入を禁止）。
//  - フック読み出しは hookMs() を経由させる（ゲート無効時は必ず 0 を返す）。
type EnvLike = Record<string, string | undefined>;

const GATE = 'AGENTSTACK_ENABLE_TEST_HOOKS';
const HOOK_PATTERN = /^AGENTSTACK_[A-Z0-9_]*TEST_[A-Z0-9_]+$/;

export function testHooksEnabled(env: EnvLike = process.env): boolean {
  return env[GATE] === '1';
}

// ゲート本体以外のテストフック env（設定済み・非空）の名前一覧。
export function enabledHookNames(env: EnvLike = process.env): string[] {
  return Object.keys(env).filter(
    (name) => name !== GATE && HOOK_PATTERN.test(name) && env[name] !== undefined && env[name] !== '',
  );
}

function isLoopbackBaseUrl(raw: string): boolean {
  try {
    const host = new URL(raw).hostname;
    return host === 'localhost' || host === '::1' || host.startsWith('127.');
  } catch {
    return false;
  }
}

// worker / driver の起動時に一度だけ呼ぶ。違反は throw（起動失敗）。
// baseUrl を渡さない場合は AGENTSTACK_STRATA_BASE_URL を検査する（未設定なら loopback 検査は省略）。
export function assertTestHooksAllowed(env: EnvLike = process.env, baseUrl?: string): void {
  const hooks = enabledHookNames(env);
  const enabled = testHooksEnabled(env);
  if (hooks.length > 0 && !enabled) {
    throw new Error(
      `Test hook env set without ${GATE}=1: ${hooks.join(', ')} — refusing startup (§9: reject, never ignore)`,
    );
  }
  if (!enabled) return;
  if (env.NODE_ENV === 'production') {
    throw new Error(`${GATE}=1 is refused when NODE_ENV=production (§9)`);
  }
  const target = baseUrl ?? env.AGENTSTACK_STRATA_BASE_URL;
  if (target !== undefined && !isLoopbackBaseUrl(target)) {
    throw new Error(`${GATE}=1 requires a loopback Strata BASE_URL (127.0.0.1 / localhost / ::1), got ${target} (§9)`);
  }
}

// フックの発火長 [ms]。ゲート無効時は常に 0（=発火しない）。
export function hookMs(name: string, env: EnvLike = process.env): number {
  if (!testHooksEnabled(env)) return 0;
  const value = Number(env[name] ?? '0');
  return Number.isFinite(value) && value > 0 ? value : 0;
}

// 文字列値のフック（SQLSTATE コード注入等）。hookMs と同一ゲート:
// ゲート無効時は必ず undefined（設定済みでも発火しない）。
export function hookValue(name: string, env: EnvLike = process.env): string | undefined {
  if (!testHooksEnabled(env)) return undefined;
  const value = env[name];
  return value !== undefined && value !== '' ? value : undefined;
}
