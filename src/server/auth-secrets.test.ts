// Issue #158: 認証4変数の Key Vault 解決経路の単体テスト。
// 実 Key Vault には接続しない（fake provider を注入）。秘密値の固定値はダミー。
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import {
  authSecretsFromKeyVault,
  cachedAuthSecret,
  ensureAuthSecrets,
  resolveAuthSecret,
  resetAuthSecretsCacheForTest,
  type AuthSecretName,
} from './auth-secrets';
import { adminAccountConfigured, adminTotpSecret, adminUsername, hashAdminPassword, sessionConfigured, signSession, verifySessionToken } from './auth';

const fakeSecrets: Record<string, string> = {
  'admin-username': 'kv-admin',
  'admin-password-hash': hashAdminPassword('dummy-password-for-test'),
  'session-secret': 'kv-session-secret-0123456789abcdef0123456789ab',
  'admin-totp-secret': 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
};

const fakeFactory = (secrets: Record<string, string> = fakeSecrets) => async () => ({
  getSecret: async (name: string) => {
    const value = secrets[name];
    if (value === undefined) throw new Error(`Key Vault secret '${name}' has no value`);
    return value;
  },
});

const kvEnv = (overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> => ({
  AGENTSTACK_SECRET_BACKEND: 'azure-keyvault',
  AGENTSTACK_KEY_VAULT_URL: 'https://kv.test',
  ...overrides,
});

describe('resolveAuthSecret（db バックエンド = 従来動作）', () => {
  it('平文 env 値をそのまま返す', async () => {
    await expect(resolveAuthSecret({
      backend: 'db',
      name: 'AGENTSTACK_SESSION_SECRET',
      env: { AGENTSTACK_SESSION_SECRET: 'plaintext-session-secret-0123456789ab' },
      providerFactory: fakeFactory(),
    })).resolves.toBe('plaintext-session-secret-0123456789ab');
  });

  it('未設定は undefined を返し provider を呼ばない', async () => {
    await expect(resolveAuthSecret({
      backend: 'db',
      name: 'AGENTSTACK_ADMIN_USERNAME',
      env: {},
      providerFactory: fakeFactory(),
    })).resolves.toBeUndefined();
  });
});

describe('resolveAuthSecret（azure-keyvault バックエンド・fail-closed）', () => {
  it('平文 env 変数は拒否する', async () => {
    await expect(resolveAuthSecret({
      backend: 'azure-keyvault',
      name: 'AGENTSTACK_SESSION_SECRET',
      env: kvEnv({ AGENTSTACK_SESSION_SECRET: 'plaintext-not-allowed' }),
      providerFactory: fakeFactory(),
    })).rejects.toThrow(/平文の AGENTSTACK_SESSION_SECRET を使用できません/);
  });

  it('シークレット名が未設定なら undefined（未設定判定は呼び出し元）', async () => {
    await expect(resolveAuthSecret({
      backend: 'azure-keyvault',
      name: 'AGENTSTACK_ADMIN_TOTP_SECRET',
      env: kvEnv(),
      providerFactory: fakeFactory(),
    })).resolves.toBeUndefined();
  });

  it('シークレット名から Key Vault で解決する', async () => {
    await expect(resolveAuthSecret({
      backend: 'azure-keyvault',
      name: 'AGENTSTACK_ADMIN_USERNAME',
      env: kvEnv({ AGENTSTACK_ADMIN_USERNAME_SECRET_REF: 'admin-username' }),
      providerFactory: fakeFactory(),
    })).resolves.toBe('kv-admin');
  });

  it('シークレット名が不正なら例外（fail-closed）', async () => {
    await expect(resolveAuthSecret({
      backend: 'azure-keyvault',
      name: 'AGENTSTACK_ADMIN_USERNAME',
      env: kvEnv({ AGENTSTACK_ADMIN_USERNAME_SECRET_REF: 'missing-secret' }),
      providerFactory: fakeFactory(),
    })).rejects.toThrow(/has no value/);
  });
});

describe('authSecretsFromKeyVault', () => {
  it('db モードでは解決処理をしない（従来動作の維持）', async () => {
    await expect(authSecretsFromKeyVault({ env: {}, providerFactory: fakeFactory() })).resolves.toEqual({});
  });

  it('シークレット名が全てあれば4変数を解決して返す', async () => {
    const resolved = await authSecretsFromKeyVault({
      env: kvEnv({
        AGENTSTACK_ADMIN_USERNAME_SECRET_REF: 'admin-username',
        AGENTSTACK_ADMIN_PASSWORD_HASH_SECRET_REF: 'admin-password-hash',
        AGENTSTACK_SESSION_SECRET_SECRET_REF: 'session-secret',
        AGENTSTACK_ADMIN_TOTP_SECRET_SECRET_REF: 'admin-totp-secret',
      }),
      providerFactory: fakeFactory(),
    });
    expect(Object.keys(resolved).sort()).toEqual([
      'AGENTSTACK_ADMIN_PASSWORD_HASH',
      'AGENTSTACK_ADMIN_TOTP_SECRET',
      'AGENTSTACK_ADMIN_USERNAME',
      'AGENTSTACK_SESSION_SECRET',
    ]);
  });

  it('部分的なシークレット名設定では解決できた分のみ返す', async () => {
    const resolved = await authSecretsFromKeyVault({
      env: kvEnv({ AGENTSTACK_SESSION_SECRET_SECRET_REF: 'session-secret' }),
      providerFactory: fakeFactory(),
    });
    expect(resolved.AGENTSTACK_SESSION_SECRET).toBe(fakeSecrets['session-secret']);
    expect(resolved.AGENTSTACK_ADMIN_USERNAME).toBeUndefined();
  });
});

describe('ensureAuthSecrets + auth.ts accessor 連携（キャッシュ経由）', () => {
  beforeEach(() => {
    resetAuthSecretsCacheForTest();
    delete process.env.AGENTSTACK_SECRET_BACKEND;
    delete process.env.AGENTSTACK_KEY_VAULT_URL;
    delete process.env.AGENTSTACK_ADMIN_USERNAME;
    delete process.env.AGENTSTACK_ADMIN_PASSWORD_HASH;
    delete process.env.AGENTSTACK_SESSION_SECRET;
    delete process.env.AGENTSTACK_ADMIN_TOTP_SECRET;
  });

  afterEach(() => {
    resetAuthSecretsCacheForTest();
  });

  it('azure-keyvault モード: 解決値が auth.ts の accessor を通って有効になる', async () => {
    const env = kvEnv({
      AGENTSTACK_ADMIN_USERNAME_SECRET_REF: 'admin-username',
      AGENTSTACK_ADMIN_PASSWORD_HASH_SECRET_REF: 'admin-password-hash',
      AGENTSTACK_SESSION_SECRET_SECRET_REF: 'session-secret',
      AGENTSTACK_ADMIN_TOTP_SECRET_SECRET_REF: 'admin-totp-secret',
    });
    // ensureAuthSecrets は process.env を読むため一時的に差し替える。
    const original = { ...process.env };
    Object.assign(process.env, env);
    try {
      await ensureAuthSecrets(fakeFactory());
      expect(adminUsername()).toBe('kv-admin');
      expect(adminAccountConfigured()).toBe(true);
      expect(adminTotpSecret()).toBe(fakeSecrets['admin-totp-secret']);
      expect(sessionConfigured()).toBe(true);
      // セッション発行〜検証が解決値のシークレットで完走する。
      const token = signSession({ id: 'admin:kv-admin', role: 'approver' });
      expect(verifySessionToken(token)?.id).toBe('admin:kv-admin');
    } finally {
      Object.keys(process.env).forEach((key) => delete process.env[key]);
      Object.assign(process.env, original);
    }
  });

  it('db モード: ensureAuthSecrets は env を変更せず従来動作のまま', async () => {
    process.env.AGENTSTACK_ADMIN_USERNAME = 'plain-admin';
    process.env.AGENTSTACK_ADMIN_PASSWORD_HASH = hashAdminPassword('another-dummy');
    await ensureAuthSecrets(fakeFactory());
    expect(cachedAuthSecret('AGENTSTACK_ADMIN_USERNAME')).toBeUndefined();
    expect(adminUsername()).toBe('plain-admin');
    expect(adminAccountConfigured()).toBe(true);
  });

  it('azure-keyvault モードでシークレット名が無い変数は未設定のまま fail-closed', async () => {
    const original = { ...process.env };
    Object.assign(process.env, kvEnv());
    try {
      await ensureAuthSecrets(fakeFactory());
      expect(adminAccountConfigured()).toBe(false);
      expect(adminTotpSecret()).toBeUndefined();
      expect(sessionConfigured()).toBe(false);
      expect(adminUsername()).toBe('admin'); // デフォルト（未設定）
    } finally {
      Object.keys(process.env).forEach((key) => delete process.env[key]);
      Object.assign(process.env, original);
    }
  });

  it('azure-keyvault モード: 解決前の env 平文フォールバックはfail-open にならない', async () => {
    // KV モードで平文 env が混入し解決が失敗した場合、accessor が env 平文を読まないこと。
    const original = { ...process.env };
    Object.assign(process.env, kvEnv({
      AGENTSTACK_ADMIN_PASSWORD_HASH: hashAdminPassword('dummy-password-for-test'),
      AGENTSTACK_SESSION_SECRET: 'plaintext-session-secret-0123456789abcdef0123456789ab',
    }));
    try {
      expect(adminAccountConfigured()).toBe(false);
      expect(sessionConfigured()).toBe(false);
    } finally {
      Object.keys(process.env).forEach((key) => delete process.env[key]);
      Object.assign(process.env, original);
    }
  });

  it('azure-keyvault モードで平文 env が混入 then fail-fast（認証変数は拒否）', async () => {
    const original = { ...process.env };
    Object.assign(process.env, kvEnv({
      AGENTSTACK_SESSION_SECRET_SECRET_REF: 'session-secret',
      AGENTSTACK_SESSION_SECRET: 'plaintext-should-be-rejected',
    }));
    try {
      await expect(ensureAuthSecrets(fakeFactory())).rejects.toThrow(/平文の AGENTSTACK_SESSION_SECRET を使用できません/);
    } finally {
      Object.keys(process.env).forEach((key) => delete process.env[key]);
      Object.assign(process.env, original);
    }
  });
});

describe('contracts 整合（infra/contracts/environment-contract.json）', () => {
  it('4変数のシークレット名が契約と一致する', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const contract = JSON.parse(readFileSync(join(process.cwd(), 'infra/contracts/environment-contract.json'), 'utf8'));
    const names: AuthSecretName[] = [
      'AGENTSTACK_ADMIN_USERNAME',
      'AGENTSTACK_ADMIN_PASSWORD_HASH',
      'AGENTSTACK_SESSION_SECRET',
      'AGENTSTACK_ADMIN_TOTP_SECRET',
    ];
    for (const name of names) {
      const entry = contract.secret.variables[name];
      expect(entry, `${name} が契約にありません`).toBeDefined();
      // 各シークレット名で解決できること（fake provider）。
      await expect(resolveAuthSecret({
        backend: 'azure-keyvault',
        name,
        env: kvEnv({ [entry.secretRefEnv]: entry.keyVaultSecretName }),
        providerFactory: fakeFactory(),
      })).resolves.toBeDefined();
    }
  });
});