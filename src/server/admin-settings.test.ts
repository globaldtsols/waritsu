// Issue #94（PO 指示）: 管理画面による Strata エンドポイント設定の純粋ロジックの単体テスト。
// DB には接続せず、パッチ適用・DB→env マージ・状態説明（秘密値の非露出）を検証する。
import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import {
  STRATA_SETTING_KEYS,
  applyStrataSettingsPatch,
  describeStrataSettings,
  mergeStrataSettings,
  parseStoredSettings,
  requireStoredTimeoutMs,
  strataEnvFromProcessEnv,
  strataSettingsPatchSchema,
  strataTimeoutUpperBoundMs,
} from './admin-settings';

describe('parseStoredSettings', () => {
  it('maps known keys and ignores unknown ones', () => {
    const stored = parseStoredSettings([
      { setting_key: 'strata.base_url', setting_value: 'http://127.0.0.1:9' },
      { setting_key: 'unknown.key', setting_value: 'ignored' },
    ]);
    expect(stored).toEqual({ baseUrl: 'http://127.0.0.1:9' });
  });
});

describe('strataSettingsPatchSchema', () => {
  it('accepts trimmed non-empty values and null (reset-to-env)', () => {
    const parsed = strataSettingsPatchSchema.parse({ baseUrl: ' https://example.test ', model: null, timeoutMs: 30000 });
    expect(parsed.baseUrl).toBe('https://example.test');
    expect(parsed.model).toBeNull();
    expect(parsed.timeoutMs).toBe(30000);
  });

  it('rejects empty strings, non-http baseUrl, and out-of-range timeout', () => {
    expect(strataSettingsPatchSchema.safeParse({ baseUrl: '' }).success).toBe(false);
    expect(strataSettingsPatchSchema.safeParse({ baseUrl: 'ftp://example.test' }).success).toBe(false);
    expect(strataSettingsPatchSchema.safeParse({ timeoutMs: 0 }).success).toBe(false);
    expect(strataSettingsPatchSchema.safeParse({ timeoutMs: 600_001 }).success).toBe(false);
    expect(strataSettingsPatchSchema.safeParse({ apiKey: '   ' }).success).toBe(false);
  });
});

describe('mergeStrataSettings (DB overrides env per key)', () => {
  it('prefers DB values and falls back to env', () => {
    const merged = mergeStrataSettings(
      { baseUrl: 'http://db.test', timeoutMs: '15000' },
      { baseUrl: 'http://env.test', apiKey: 'env-key', timeoutMs: 30_000 },
    );
    expect(merged.baseUrl).toBe('http://db.test');
    expect(merged.apiKey).toBe('env-key');
    expect(merged.timeoutMs).toBe(15000);
  });
});

describe('strataEnvFromProcessEnv', () => {
  it('trims, treats empty as unset, and parses timeout only when finite', () => {
    const env = strataEnvFromProcessEnv({
      AGENTSTACK_STRATA_BASE_URL: ' http://127.0.0.1:9 ',
      AGENTSTACK_STRATA_API_KEY: '',
      AGENTSTACK_STRATA_TIMEOUT_MS: 'not-a-number',
    });
    expect(env.baseUrl).toBe('http://127.0.0.1:9');
    expect(env.apiKey).toBeUndefined();
    expect(env.timeoutMs).toBeUndefined();
  });
});

describe('applyStrataSettingsPatch', () => {
  it('splits upserts and removals and reports the next DB state', () => {
    const { upserts, removals, next } = applyStrataSettingsPatch(
      { model: 'old-model', apiKey: 'stored-key' },
      { model: 'new-model', apiKey: null },
    );
    expect(upserts).toEqual([{ key: 'strata.model', value: 'new-model' }]);
    expect(removals).toEqual(['strata.api_key']);
    expect(next).toEqual({ model: 'new-model' });
  });

  it('leaves omitted keys untouched', () => {
    const { upserts, removals, next } = applyStrataSettingsPatch({ baseUrl: 'http://db.test' }, {});
    expect(upserts).toEqual([]);
    expect(removals).toEqual([]);
    expect(next).toEqual({ baseUrl: 'http://db.test' });
  });

  it('fails closed when the Cloudflare Access pair becomes incomplete (422)', () => {
    // DB に片方が残っていて、パッチがもう片方だけ消す場合は拒否。
    expect(() => applyStrataSettingsPatch(
      { accessClientId: 'id', accessClientSecret: 'secret' },
      { accessClientSecret: null },
    )).toThrow(ApiError);
    // env 側に片方がある場合も同様に拒否（DB + env 合成で判定）。
    expect(() => applyStrataSettingsPatch({}, { accessClientId: 'id' }, { accessClientSecret: 'secret' })).not.toThrow();
    expect(() => applyStrataSettingsPatch({}, { accessClientId: 'id' }, {})).toThrow(ApiError);
  });

  it('allows resetting both Access fields together', () => {
    const { removals, next } = applyStrataSettingsPatch(
      { accessClientId: 'id', accessClientSecret: 'secret' },
      { accessClientId: null, accessClientSecret: null },
    );
    expect(removals).toEqual(['strata.access_client_id', 'strata.access_client_secret']);
    expect(next).toEqual({});
  });
});

describe('describeStrataSettings', () => {
  it('reports per-field source without ever exposing secret values', () => {
    const status = describeStrataSettings(
      { baseUrl: 'http://db.test', apiKey: 'db-secret', timeoutMs: '15000' },
      { model: 'env-model', accessClientId: 'env-id', accessClientSecret: 'env-secret' },
    );
    expect(status.fields.baseUrl).toEqual({ configured: true, source: 'database' });
    expect(status.fields.apiKey).toEqual({ configured: true, source: 'database' });
    expect(status.fields.model).toEqual({ configured: true, source: 'environment' });
    expect(status.fields.accessClientId).toEqual({ configured: true, source: 'environment' });
    expect(status.fields.timeoutMs).toEqual({ configured: true, source: 'database' });
    expect(status.timeoutMs).toBe(15000);
    expect(status.model).toBe('env-model');
    expect(status.baseUrl).toBe('http://db.test');
    expect(status.accessClientConfigured).toBe(true);
    expect(status.accessClientPartial).toBe(false);
    // 秘密値そのものは応答に含めない。
    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain('db-secret');
    expect(serialized).not.toContain('env-secret');
  });

  it('flags a partial Access pair (fail-closed at driver startup)', () => {
    const status = describeStrataSettings({}, { accessClientId: 'only-id' });
    expect(status.accessClientConfigured).toBe(false);
    expect(status.accessClientPartial).toBe(true);
    expect(status.fields.accessClientSecret).toEqual({ configured: false, source: 'unset' });
  });

  it('covers every Strata setting key with a field entry', () => {
    const status = describeStrataSettings({}, {});
    for (const key of Object.values(STRATA_SETTING_KEYS)) {
      expect(key.startsWith('strata.')).toBe(true);
    }
    expect(Object.keys(status.fields)).toHaveLength(Object.keys(STRATA_SETTING_KEYS).length);
  });
});
describe('apiKeySecretRef（Issue #94: Key Vault シークレット名）', () => {
  it('parses and merges per key (DB overrides env)', () => {
    const stored = parseStoredSettings([{ setting_key: 'strata.api_key_secret_ref', setting_value: 'strata-api-key' }]);
    expect(stored.apiKeySecretRef).toBe('strata-api-key');
    const merged = mergeStrataSettings(
      { apiKeySecretRef: 'db-ref' },
      { apiKeySecretRef: 'env-ref' },
    );
    expect(merged.apiKeySecretRef).toBe('db-ref');
    expect(strataEnvFromProcessEnv({ AGENTSTACK_STRATA_API_KEY_SECRET_REF: ' env-ref ' }).apiKeySecretRef).toBe('env-ref');
  });

  it('rejects plaintext apiKey with 422 when backend is azure-keyvault', () => {
    expect(() => applyStrataSettingsPatch(
      {}, { apiKey: 'plaintext' }, {}, { AGENTSTACK_SECRET_BACKEND: 'azure-keyvault' },
    )).toThrow(ApiError);
    // シークレット名の保存は許容。db バックエンドでは平文も従来どおり許容。
    expect(() => applyStrataSettingsPatch(
      {}, { apiKeySecretRef: 'strata-api-key' }, {}, { AGENTSTACK_SECRET_BACKEND: 'azure-keyvault' },
    )).not.toThrow();
    expect(() => applyStrataSettingsPatch({}, { apiKey: 'plaintext' }, {}, {})).not.toThrow();
  });

  it('blocks other updates while a plaintext row remains in azure-keyvault mode', () => {
    const kvEnv = { AGENTSTACK_SECRET_BACKEND: 'azure-keyvault' };
    // 既存の平文行を残したまま他フィールドだけ更新することは不可（422）。
    expect(() => applyStrataSettingsPatch(
      { apiKey: 'plaintext-row' }, { model: 'gpt-x' }, {}, kvEnv,
    )).toThrow(ApiError);
    // 平文行の削除（apiKey: null）は許可。
    expect(() => applyStrataSettingsPatch(
      { apiKey: 'plaintext-row' }, { apiKey: null }, {}, kvEnv,
    )).not.toThrow();
  });

  it('validates apiKeySecretRef against Key Vault naming rules', () => {
    // 不正名（英数・ハイフン以外／英数始まりでない／128 文字超）はスキーマで拒否（ルート層で 422）。
    expect(strataSettingsPatchSchema.safeParse({ apiKeySecretRef: 'bad_name' }).success).toBe(false);
    expect(strataSettingsPatchSchema.safeParse({ apiKeySecretRef: '-leading-hyphen' }).success).toBe(false);
    expect(strataSettingsPatchSchema.safeParse({ apiKeySecretRef: 'x'.repeat(128) }).success).toBe(false);
    expect(strataSettingsPatchSchema.safeParse({ apiKeySecretRef: 'strata-api-key-1' }).success).toBe(true);
    expect(strataSettingsPatchSchema.safeParse({ apiKeySecretRef: null }).success).toBe(true);
  });

  it('reports the secret backend and ref in status without exposing secrets', () => {
    const status = describeStrataSettings(
      { apiKeySecretRef: 'strata-api-key' },
      {},
      { AGENTSTACK_SECRET_BACKEND: 'azure-keyvault' },
    );
    expect(status.secretBackend).toBe('azure-keyvault');
    expect(status.apiKeySecretRef).toBe('strata-api-key');
    expect(status.fields.apiKeySecretRef).toEqual({ configured: true, source: 'database' });
    expect(describeStrataSettings({}, {}).secretBackend).toBe('db');
  });

  it('fails fast on an unknown secret backend when describing status', () => {
    expect(() => describeStrataSettings({}, {}, { AGENTSTACK_SECRET_BACKEND: 'vault' })).toThrow(/must be one of/);
  });
});

describe('accessClientSecretRef（Issue #159(a): Access シークレットの Key Vault 参照）', () => {
  it('parses and merges per key (DB overrides env)', () => {
    const stored = parseStoredSettings([{ setting_key: 'strata.access_client_secret_ref', setting_value: 'strata-access-secret' }]);
    expect(stored.accessClientSecretRef).toBe('strata-access-secret');
    const merged = mergeStrataSettings(
      { accessClientSecretRef: 'db-ref' },
      { accessClientSecretRef: 'env-ref' },
    );
    expect(merged.accessClientSecretRef).toBe('db-ref');
    expect(strataEnvFromProcessEnv({ AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET_REF: ' env-ref ' }).accessClientSecretRef).toBe('env-ref');
  });

  it('validates accessClientSecretRef against Key Vault naming rules', () => {
    expect(strataSettingsPatchSchema.safeParse({ accessClientSecretRef: 'bad_name' }).success).toBe(false);
    expect(strataSettingsPatchSchema.safeParse({ accessClientSecretRef: '-leading-hyphen' }).success).toBe(false);
    expect(strataSettingsPatchSchema.safeParse({ accessClientSecretRef: 'x'.repeat(128) }).success).toBe(false);
    expect(strataSettingsPatchSchema.safeParse({ accessClientSecretRef: 'strata-access-secret-1' }).success).toBe(true);
    expect(strataSettingsPatchSchema.safeParse({ accessClientSecretRef: null }).success).toBe(true);
  });

  it('rejects plaintext accessClientSecret with 422 when backend is azure-keyvault', () => {
    const kvEnv = { AGENTSTACK_SECRET_BACKEND: 'azure-keyvault' };
    expect(() => applyStrataSettingsPatch(
      {}, { accessClientSecret: 'plaintext' }, {}, kvEnv,
    )).toThrow(ApiError);
    // シークレット名の保存は許容。db バックエンドでは平文も従来どおり許容。
    expect(() => applyStrataSettingsPatch(
      { accessClientId: 'id' }, { accessClientSecretRef: 'strata-access-secret' }, {}, kvEnv,
    )).not.toThrow();
    expect(() => applyStrataSettingsPatch(
      { accessClientId: 'id' }, { accessClientSecret: 'plaintext' }, {}, {},
    )).not.toThrow();
  });

  it('blocks other updates while a plaintext access secret row remains in azure-keyvault mode', () => {
    const kvEnv = { AGENTSTACK_SECRET_BACKEND: 'azure-keyvault' };
    expect(() => applyStrataSettingsPatch(
      { accessClientSecret: 'plaintext-row' }, { model: 'gpt-x' }, {}, kvEnv,
    )).toThrow(ApiError);
    // 平文行の削除（accessClientSecret: null）は許可。
    expect(() => applyStrataSettingsPatch(
      { accessClientSecret: 'plaintext-row' }, { accessClientSecret: null }, {}, kvEnv,
    )).not.toThrow();
  });

  it('treats the ref as the secret presence for the Access pair rule in azure-keyvault mode', () => {
    const kvEnv = { AGENTSTACK_SECRET_BACKEND: 'azure-keyvault' };
    // ID + 参照（平文なし）は成立。
    expect(() => applyStrataSettingsPatch(
      {}, { accessClientId: 'id', accessClientSecretRef: 'ref' }, {}, kvEnv,
    )).not.toThrow();
    // ID のみ（秘密の所在なし）は fail-closed。
    expect(() => applyStrataSettingsPatch(
      {}, { accessClientId: 'id' }, {}, kvEnv,
    )).toThrow(ApiError);
    // 参照のみ（ID なし）も fail-closed。
    expect(() => applyStrataSettingsPatch(
      {}, { accessClientSecretRef: 'ref' }, {}, kvEnv,
    )).toThrow(ApiError);
  });

  it('does not count the ref as secret presence in db mode (ref is unused there)', () => {
    // db モードでは実体は平文（stored ?? env）。参照だけではペア incomplete。
    expect(() => applyStrataSettingsPatch(
      {}, { accessClientId: 'id', accessClientSecretRef: 'ref' }, {}, {},
    )).toThrow(ApiError);
  });

  it('reports the ref in status and counts it as configured in azure-keyvault mode', () => {
    const status = describeStrataSettings(
      { accessClientId: 'id', accessClientSecretRef: 'strata-access-secret' },
      {},
      { AGENTSTACK_SECRET_BACKEND: 'azure-keyvault' },
    );
    expect(status.accessClientSecretRef).toBe('strata-access-secret');
    expect(status.fields.accessClientSecretRef).toEqual({ configured: true, source: 'database' });
    expect(status.accessClientConfigured).toBe(true);
    expect(status.accessClientPartial).toBe(false);
    // db モードでは参照のみを「設定済み」と数えない。
    const dbStatus = describeStrataSettings(
      { accessClientId: 'id', accessClientSecretRef: 'strata-access-secret' },
      {},
    );
    expect(dbStatus.accessClientConfigured).toBe(false);
    expect(dbStatus.accessClientPartial).toBe(true);
  });
});

describe('strataTimeoutUpperBoundMs / §8-4 制約（レビュー指摘対応）', () => {
  it('defaults to floor((150000-30000)/4)=30000 with the default attempt deadline', () => {
    expect(strataTimeoutUpperBoundMs({})).toBe(30_000);
  });

  it('derives the bound from a custom attempt deadline env', () => {
    expect(strataTimeoutUpperBoundMs({ AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS: '230000' })).toBe(50_000);
  });

  it('relaxes to attemptDeadline-1 when the test-hook gate is enabled', () => {
    expect(strataTimeoutUpperBoundMs({
      AGENTSTACK_ENABLE_TEST_HOOKS: '1',
      AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS: '150000',
    })).toBe(149_999);
  });
});

describe('applyStrataSettingsPatch §8-4 timeout guard', () => {
  it('rejects a timeout that would break the next driver startup (422)', () => {
    // 既定アテンプト期限 150000 → 上限 30000。60000 は保存時点では拒否する。
    expect(() => applyStrataSettingsPatch({}, { timeoutMs: 60_000 }, {}, {})).toThrow(ApiError);
    expect(() => applyStrataSettingsPatch({}, { timeoutMs: 30_000 }, {}, {})).not.toThrow();
  });

  it('honors a larger attempt deadline from runtime env', () => {
    expect(() => applyStrataSettingsPatch(
      {}, { timeoutMs: 50_000 }, {}, { AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS: '230000' },
    )).not.toThrow();
  });

  it('does not check the bound when timeoutMs is omitted or reset (null)', () => {
    expect(() => applyStrataSettingsPatch({ timeoutMs: '15000' }, { timeoutMs: null }, {}, {})).not.toThrow();
    expect(() => applyStrataSettingsPatch({}, { model: 'm' }, {}, {})).not.toThrow();
  });
});

describe('requireStoredTimeoutMs / 破損行の fail-fast', () => {
  it('accepts positive integers only', () => {
    expect(requireStoredTimeoutMs('15000')).toBe(15_000);
    expect(() => requireStoredTimeoutMs('abc')).toThrow(/positive integer/);
    expect(() => requireStoredTimeoutMs('-5')).toThrow(/positive integer/);
    expect(() => requireStoredTimeoutMs('1.5')).toThrow(/positive integer/);
    expect(() => requireStoredTimeoutMs('0')).toThrow(/positive integer/);
  });

  it('mergeStrataSettings falls back to env for a corrupt stored timeout (display only)', () => {
    const merged = mergeStrataSettings({ timeoutMs: 'garbage' }, { timeoutMs: 30_000 });
    expect(merged.timeoutMs).toBe(30_000);
  });
});
