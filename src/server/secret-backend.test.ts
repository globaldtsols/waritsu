// Issue #94（PO 決定 2026-12-06）: 秘密値バックエンド（db / azure-keyvault）の単体テスト。
// 実 Key Vault には接続しない（provider は fake を注入）。
import { describe, expect, it } from 'vitest';
import {
  resolveStartupApiKey,
  secretBackendFromEnv,
  type SecretProvider,
  type SecretProviderFactory,
} from './secret-backend';

describe('secretBackendFromEnv', () => {
  it('defaults to db for unset, empty, and db', () => {
    expect(secretBackendFromEnv({})).toBe('db');
    expect(secretBackendFromEnv({ AGENTSTACK_SECRET_BACKEND: '' })).toBe('db');
    expect(secretBackendFromEnv({ AGENTSTACK_SECRET_BACKEND: ' db ' })).toBe('db');
  });

  it('accepts azure-keyvault (case-insensitive)', () => {
    expect(secretBackendFromEnv({ AGENTSTACK_SECRET_BACKEND: 'Azure-KeyVault' })).toBe('azure-keyvault');
  });

  it('fails fast on unknown values', () => {
    expect(() => secretBackendFromEnv({ AGENTSTACK_SECRET_BACKEND: 'aws-sm' })).toThrow(/must be one of/);
  });
});

const fakeProvider: SecretProvider = { getSecret: async () => 'kv-resolved-key' };
const fakeFactory: SecretProviderFactory = async () => fakeProvider;

describe('resolveStartupApiKey（db バックエンド）', () => {
  it('prefers stored plaintext and falls back to env (legacy behavior)', async () => {
    await expect(resolveStartupApiKey({
      backend: 'db', storedApiKey: 'stored', envApiKey: 'env',
      env: {}, providerFactory: fakeFactory,
    })).resolves.toBe('stored');
    await expect(resolveStartupApiKey({
      backend: 'db', envApiKey: 'env', env: {}, providerFactory: fakeFactory,
    })).resolves.toBe('env');
    await expect(resolveStartupApiKey({ backend: 'db', env: {}, providerFactory: fakeFactory })).resolves.toBeUndefined();
  });
});

describe('resolveStartupApiKey（azure-keyvault バックエンド・fail-closed）', () => {
  it('rejects plaintext stored apiKey (PO: 秘密値は DB に入れない)', async () => {
    await expect(resolveStartupApiKey({
      backend: 'azure-keyvault', storedApiKey: 'plaintext', storedSecretRef: 'ref',
      env: {}, providerFactory: fakeFactory,
    })).rejects.toThrow(/平文 API キーをadmin_settings/);
  });

  it('rejects plaintext env apiKey', async () => {
    await expect(resolveStartupApiKey({
      backend: 'azure-keyvault', envApiKey: 'plaintext', storedSecretRef: 'ref',
      env: {}, providerFactory: fakeFactory,
    })).rejects.toThrow(/平文 API キーをAGENTSTACK_STRATA_API_KEY/);
  });

  it('requires a secret ref from DB or env', async () => {
    await expect(resolveStartupApiKey({
      backend: 'azure-keyvault', env: {}, providerFactory: fakeFactory,
    })).rejects.toThrow(/シークレット名.*が必須/);
    await expect(resolveStartupApiKey({
      backend: 'azure-keyvault', storedSecretRef: '   ', env: {}, providerFactory: fakeFactory,
    })).rejects.toThrow(/シークレット名.*が必須/);
  });

  it('resolves the key from the provider by secret name (stored ref wins over env)', async () => {
    const seen: string[] = [];
    const factory: SecretProviderFactory = async (env) => {
      expect(env.AGENTSTACK_KEY_VAULT_URL).toBe('https://kv.test');
      return { getSecret: async (name) => { seen.push(name); return 'vault-key'; } };
    };
    await expect(resolveStartupApiKey({
      backend: 'azure-keyvault', storedSecretRef: 'db-ref', envSecretRef: 'env-ref',
      env: { AGENTSTACK_KEY_VAULT_URL: 'https://kv.test' }, providerFactory: factory,
    })).resolves.toBe('vault-key');
    expect(seen).toEqual(['db-ref']);
    await expect(resolveStartupApiKey({
      backend: 'azure-keyvault', envSecretRef: 'env-ref',
      env: { AGENTSTACK_KEY_VAULT_URL: 'https://kv.test' }, providerFactory: factory,
    })).resolves.toBe('vault-key');
    expect(seen).toEqual(['db-ref', 'env-ref']);
  });

  it('propagates provider failures (fail-fast, no plaintext fallback)', async () => {
    const factory: SecretProviderFactory = async () => ({
      getSecret: async () => { throw new Error('403 Forbidden'); },
    });
    await expect(resolveStartupApiKey({
      backend: 'azure-keyvault', storedSecretRef: 'ref', env: {}, providerFactory: factory,
    })).rejects.toThrow('403 Forbidden');
  });
});

describe('createAzureKeyVaultProvider（env 検証のみ・SDK は呼ばない）', () => {
  it('requires an https AGENTSTACK_KEY_VAULT_URL', async () => {
    const { createAzureKeyVaultProvider } = await import('./secret-backend');
    await expect(createAzureKeyVaultProvider({})).rejects.toThrow(/https:\/\/ URL/);
    await expect(createAzureKeyVaultProvider({ AGENTSTACK_KEY_VAULT_URL: 'http://kv.test' })).rejects.toThrow(/https:\/\/ URL/);
  });
});

describe('秘密値の露出禁止（ログ・例外メッセージ）', () => {
  it('does not include resolved secret values in error messages', async () => {
    const factory: SecretProviderFactory = async () => ({
      getSecret: async () => 'super-secret-value',
    });
    // 解決成功時は値を返すだけ。例外経路のメッセージに秘密値を含めない。
    const value = await resolveStartupApiKey({
      backend: 'azure-keyvault', storedSecretRef: 'ref', env: {}, providerFactory: factory,
    });
    expect(value).toBe('super-secret-value');
    const error = await resolveStartupApiKey({
      backend: 'azure-keyvault', env: {}, providerFactory: fakeFactory,
    }).catch((caught: Error) => caught.message);
    expect(String(error)).not.toContain('super-secret-value');
  });
});
