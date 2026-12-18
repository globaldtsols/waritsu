// Issue #94（PO 指示）: 管理画面による Strata エンドポイント設定。
// admin_settings テーブル（migration 013）に保存した設定を env 変数で上書きする。
// このモジュールは DB に接続しない（zod と ApiError のみ参照）。DB 読み書きは
// API ルートと worker がそれぞれ行い、純粋関数でマージルールを共有する。
// 秘密値の取扱い: API/画面には値を返さず「設定済み」フラグと取得元のみ返す。
import { z } from 'zod';
import { ApiError } from './api';
import { secretBackendFromEnv } from './secret-backend';
import { testHooksEnabled } from './test-hooks';

export const STRATA_SETTING_KEYS = {
  baseUrl: 'strata.base_url',
  apiKey: 'strata.api_key',
  // Issue #94（PO 決定 2026-12-06）: Key Vault シークレット名（参照）。秘密値本体は
  // AGENTSTACK_SECRET_BACKEND=azure-keyvault 時に Key Vault から取得する。
  // ここにはシークレット名のみを保存し、秘密値は置かない。
  apiKeySecretRef: 'strata.api_key_secret_ref',
  model: 'strata.model',
  timeoutMs: 'strata.timeout_ms',
  accessClientId: 'strata.access_client_id',
  accessClientSecret: 'strata.access_client_secret',
  // Issue #159(a): Key Vault シークレット名（参照）。apiKeySecretRef と同じ規則で、
  // azure-keyvault モードでは Access クライアント シークレットの秘密値本体を
  // DB に保存せず、このシークレット名を Key Vault から解決する。
  accessClientSecretRef: 'strata.access_client_secret_ref',
} as const;

export type StrataSettingKey = (typeof STRATA_SETTING_KEYS)[keyof typeof STRATA_SETTING_KEYS];

// 管理画面からの更新ペイロード。null は「DB 値を削除して env に戻す」を意味する。
// 省略（undefined）は「変更なし」。秘密値は空文字を許さず、変更時にのみ送る。
export const strataSettingsPatchSchema = z.object({
  baseUrl: z.string().trim().min(1).max(2048).refine(
    (value) => /^https?:\/\//.test(value),
    'baseUrl must start with http:// or https://',
  ).nullish(),
  apiKey: z.string().trim().min(1).max(4096).nullish(),
  // Key Vault シークレット名の命名規則（英数・ハイフン・1〜127文字・英数始まり）で保存時ゲートする。
  apiKeySecretRef: z.string().trim().min(1).max(127).regex(/^[A-Za-z0-9][A-Za-z0-9-]*$/).nullish(),
  model: z.string().trim().min(1).max(256).nullish(),
  timeoutMs: z.number().int().positive().max(600_000).nullish(),
  accessClientId: z.string().trim().min(1).max(1024).nullish(),
  accessClientSecret: z.string().trim().min(1).max(4096).nullish(),
  // Key Vault シークレット名の命名規則は apiKeySecretRef と同一（保存時ゲート）。
  accessClientSecretRef: z.string().trim().min(1).max(127).regex(/^[A-Za-z0-9][A-Za-z0-9-]*$/).nullish(),
});
export type StrataSettingsPatch = z.infer<typeof strataSettingsPatchSchema>;

export type StoredStrataSettings = Partial<Record<keyof typeof STRATA_SETTING_KEYS, string>>;

type SettingRow = { setting_key: string; setting_value: string };

// admin_settings 行 → キー名ベースの文字列マップ。未知のキーは無視する。
export function parseStoredSettings(rows: SettingRow[]): StoredStrataSettings {
  const byKey = new Map<string, keyof StoredStrataSettings>(
    Object.entries(STRATA_SETTING_KEYS).map(
      ([name, key]) => [key, name] as [string, keyof StoredStrataSettings],
    ),
  );
  const stored: Record<string, string> = {};
  for (const row of rows) {
    const name = byKey.get(row.setting_key);
    if (name) stored[name] = row.setting_value;
  }
  return stored as StoredStrataSettings;
}

export type StrataEnvSettings = {
  baseUrl?: string;
  apiKey?: string;
  apiKeySecretRef?: string;
  model?: string;
  timeoutMs?: number;
  accessClientId?: string;
  accessClientSecret?: string;
  accessClientSecretRef?: string;
};

// DB の timeout 値の厳格検証（DB 直編集などの破損行は worker 起動時に fail-fast する）。
export function requireStoredTimeoutMs(value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`admin_settings: strata.timeout_ms must be a positive integer, got '${value}'`);
  }
  return parsed;
}

// 現行 env の §8-4（設計 §8 数式 4 / 緩和版）を満たす許容 timeoutMs の上限を計算する。
// テストフックゲート有効時は TIMEOUT_MS < ATTEMPT_DEADLINE_MS へ緩和。
export function strataTimeoutUpperBoundMs(env: Record<string, string | undefined> = {}): number {
  const raw = Number(env.AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS ?? '150000');
  const attemptDeadline = Number.isFinite(raw) && raw > 0 ? raw : 150_000;
  if (testHooksEnabled(env)) return Math.floor(attemptDeadline) - 1;
  return Math.floor((attemptDeadline - 30_000) / 4);
}

// DB 設定を env 設定で埋める（キー単位で DB が env を上書き）。
export function mergeStrataSettings(stored: StoredStrataSettings, env: StrataEnvSettings): StrataEnvSettings {
  const storedTimeout = stored.timeoutMs !== undefined ? Number(stored.timeoutMs) : undefined;
  return {
    baseUrl: stored.baseUrl ?? env.baseUrl,
    apiKey: stored.apiKey ?? env.apiKey,
    apiKeySecretRef: stored.apiKeySecretRef ?? env.apiKeySecretRef,
    model: stored.model ?? env.model,
    // 破損行（非正整数）は表示上 env へフォールバックする。worker 側は別関数で fail-fast。
    timeoutMs:
      storedTimeout !== undefined && Number.isInteger(storedTimeout) && storedTimeout > 0
        ? storedTimeout
        : env.timeoutMs,
    accessClientId: stored.accessClientId ?? env.accessClientId,
    accessClientSecret: stored.accessClientSecret ?? env.accessClientSecret,
    accessClientSecretRef: stored.accessClientSecretRef ?? env.accessClientSecretRef,
  };
}

// worker 起動時に process.env から Strata 関連設定を取り出す（未設定は undefined）。
export function strataEnvFromProcessEnv(env: Record<string, string | undefined>): StrataEnvSettings {
  const trim = (value: string | undefined) => (value !== undefined && value.trim() !== '' ? value.trim() : undefined);
  const timeoutRaw = trim(env.AGENTSTACK_STRATA_TIMEOUT_MS);
  let timeoutMs: number | undefined;
  if (timeoutRaw !== undefined) {
    const parsed = Number(timeoutRaw);
    if (Number.isFinite(parsed)) timeoutMs = parsed;
  }
  return {
    baseUrl: trim(env.AGENTSTACK_STRATA_BASE_URL),
    apiKey: trim(env.AGENTSTACK_STRATA_API_KEY),
    apiKeySecretRef: trim(env.AGENTSTACK_STRATA_API_KEY_SECRET_REF),
    model: trim(env.AGENTSTACK_STRATA_MODEL),
    timeoutMs,
    accessClientId: trim(env.AGENTSTACK_STRATA_ACCESS_CLIENT_ID),
    accessClientSecret: trim(env.AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET),
    accessClientSecretRef: trim(env.AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET_REF),
  };
}

// パッチを現在の（DB）設定に適用した結果。
// - upserts: DB に保存するキーと値（null 値のキーは保存しない）
// - removals: DB から削除するキー（null パッチ）
// - next: 反映後の DB 設定（画面の「次状態」表示用）
// Cloudflare Access の ID/シークレットは両方または両なしのみ許可（片方のみは fail-closed）。
export function applyStrataSettingsPatch(
  current: StoredStrataSettings,
  patch: StrataSettingsPatch,
  env: StrataEnvSettings = {},
  runtimeEnv: Record<string, string | undefined> = {},
): { upserts: Array<{ key: StrataSettingKey; value: string }>; removals: StrataSettingKey[]; next: StoredStrataSettings } {
  const upserts: Array<{ key: StrataSettingKey; value: string }> = [];
  const removals: StrataSettingKey[] = [];
  const next: Record<string, string> = { ...current };

  for (const [name, key] of Object.entries(STRATA_SETTING_KEYS) as Array<[keyof typeof STRATA_SETTING_KEYS, StrataSettingKey]>) {
    const value = patch[name];
    if (value === undefined) continue; // 変更なし
    if (value === null) {
      removals.push(key);
      delete next[name];
    } else {
      const storedValue = typeof value === 'number' ? String(value) : value;
      upserts.push({ key, value: storedValue });
      next[name] = storedValue;
    }
  }

  // §8-4: 現行 env のアテンプト期限から決まる上限を超える timeout を保存すると
  // 次回 driver 起動が fail-fast するため、保存時点（422）で拒否する。
  if (patch.timeoutMs !== undefined && patch.timeoutMs !== null) {
    const bound = strataTimeoutUpperBoundMs(runtimeEnv);
    if (patch.timeoutMs > bound) {
      throw new ApiError(
        422,
        `timeoutMs must be <= ${bound} ms to satisfy the §8-4 startup constraint of the current ATTEMPT_DEADLINE_MS`,
      );
    }
  }

  // fail-closed: マージ後の Access トークンが片方のみなら拒否（DB 値と env 値を合わせて判定）。
  // azure-keyvault モードではシークレット名（参照）も秘密値の所在とみなす
  // （平文は残せないため、実体は参照または Key Vault 解決値になる）。
  const backend = secretBackendFromEnv(runtimeEnv);
  const merged = mergeStrataSettings(next as StoredStrataSettings, env);
  const accessSecretPresent = Boolean(merged.accessClientSecret)
    || (backend === 'azure-keyvault' && Boolean(merged.accessClientSecretRef));
  if (Boolean(merged.accessClientId) !== accessSecretPresent) {
    throw new ApiError(422, 'strata.access_client_id and strata.access_client_secret must be set together');
  }

  // fail-closed（PO 決定 2026-12-06 / Issue #159(a)）: azure-keyvault バックエンドでは
  // 平文の秘密値を DB に残せない（秘密値は PaaS 側で管理。DB にはシークレット名のみ）。
  // 新規 upsert だけでなく、既存の平文行を残したまま他フィールドだけ更新する
  // 経路も拒否する（各平文キーの null による削除は許可）。
  if (backend === 'azure-keyvault' && next.apiKey !== undefined) {
    throw new ApiError(
      422,
      'AGENTSTACK_SECRET_BACKEND=azure-keyvault: plaintext strata.api_key cannot remain in the database; remove it (set apiKey to null or DELETE) and set apiKeySecretRef (Key Vault secret name) instead',
    );
  }
  if (backend === 'azure-keyvault' && next.accessClientSecret !== undefined) {
    throw new ApiError(
      422,
      'AGENTSTACK_SECRET_BACKEND=azure-keyvault: plaintext strata.access_client_secret cannot remain in the database; remove it (set accessClientSecret to null or DELETE) and set accessClientSecretRef (Key Vault secret name) instead',
    );
  }
  return { upserts, removals, next: next as StoredStrataSettings };
}

export type StrataSettingsStatus = {
  fields: Record<keyof typeof STRATA_SETTING_KEYS, {
    configured: boolean;
    source: 'database' | 'environment' | 'unset';
  }>;
  timeoutMs: number | null;
  model: string | null;
  baseUrl: string | null;
  apiKeySecretRef: string | null;
  accessClientSecretRef: string | null;
  secretBackend: 'db' | 'azure-keyvault';
  accessClientConfigured: boolean;
  accessClientPartial: boolean;
};

// 管理画面向けの状態。秘密値（apiKey / accessClientSecret）は値を返さずフラグのみ。
// apiKeySecretRef / accessClientSecretRef はシークレット名（参照）であり秘密値では
// ないため実値を返す。
export function describeStrataSettings(
  stored: StoredStrataSettings,
  env: StrataEnvSettings,
  runtimeEnv: Record<string, string | undefined> = {},
): StrataSettingsStatus {
  const field = (name: keyof typeof STRATA_SETTING_KEYS): { configured: boolean; source: 'database' | 'environment' | 'unset' } => {
    if (stored[name] !== undefined) return { configured: true, source: 'database' };
    if (env[name] !== undefined) return { configured: true, source: 'environment' };
    return { configured: false, source: 'unset' };
  };
  const backend = secretBackendFromEnv(runtimeEnv);
  const merged = mergeStrataSettings(stored, env);
  const accessSecretPresent = Boolean(merged.accessClientSecret)
    || (backend === 'azure-keyvault' && Boolean(merged.accessClientSecretRef));
  return {
    fields: {
      baseUrl: field('baseUrl'),
      apiKey: field('apiKey'),
      apiKeySecretRef: field('apiKeySecretRef'),
      model: field('model'),
      timeoutMs: field('timeoutMs'),
      accessClientId: field('accessClientId'),
      accessClientSecret: field('accessClientSecret'),
      accessClientSecretRef: field('accessClientSecretRef'),
    },
    timeoutMs: merged.timeoutMs ?? null,
    model: merged.model ?? null,
    baseUrl: merged.baseUrl ?? null,
    apiKeySecretRef: merged.apiKeySecretRef ?? null,
    accessClientSecretRef: merged.accessClientSecretRef ?? null,
    secretBackend: backend,
    accessClientConfigured: Boolean(merged.accessClientId) && accessSecretPresent,
    accessClientPartial: Boolean(merged.accessClientId) !== accessSecretPresent,
  };
}
