// Issue #158: 認証4変数（ユーザー名・パスワードハッシュ・セッションシークレット・TOTP シークレット）
// の Key Vault 解決経路。既存の secret-backend.ts（#94: strata API キー / #159(a): Access クライアント）
// と同じ fail-closed 規則を認証変数に適用する:
// - db モード（既定）: 従来どおり平文の env 変数を使う（ローカル Compose 開発・PO 承認済み）。
// - azure-keyvault モード: 平文の env 変数は拒否し、シークレット名
//   （AGENTSTACK_*_SECRET_REF）を Key Vault から解決する。未取得・取得失敗は例外（fail-closed）。
// シークレット名は infra/contracts/environment-contract.json の keyVaultSecretName と一致させる。
//
// Next.js 経路: 起動時に一度だけ解決し（ensureAuthSecrets で明示的に呼ぶ）、
// 解決済みキャッシュを同期 accessor（auth.ts の既存関数）が読む。
// Worker 経路: authSecretsFromKeyVault() で解決値を取得し、起動時に env へ反映する。
// 実 Key Vault への接続検証は未実施（#159: staging での実環境検証が必要）。
import { secretBackendFromEnv, type SecretProviderFactory } from './secret-backend';

export type AuthSecretName =
  | 'AGENTSTACK_ADMIN_USERNAME'
  | 'AGENTSTACK_ADMIN_PASSWORD_HASH'
  | 'AGENTSTACK_SESSION_SECRET'
  | 'AGENTSTACK_ADMIN_TOTP_SECRET';

const SECRET_REF_ENV_BY_NAME: Record<AuthSecretName, string> = {
  AGENTSTACK_ADMIN_USERNAME: 'AGENTSTACK_ADMIN_USERNAME_SECRET_REF',
  AGENTSTACK_ADMIN_PASSWORD_HASH: 'AGENTSTACK_ADMIN_PASSWORD_HASH_SECRET_REF',
  AGENTSTACK_SESSION_SECRET: 'AGENTSTACK_SESSION_SECRET_SECRET_REF',
  AGENTSTACK_ADMIN_TOTP_SECRET: 'AGENTSTACK_ADMIN_TOTP_SECRET_SECRET_REF',
};

const nonEmpty = (value?: string): string | undefined =>
  value !== undefined && value.trim() !== '' ? value : undefined;

// 1変数の解決（純粋関数・provider 注入でテストする）。
// db モードでは平文 env をそのまま返し、 azure-keyvault モードでは:
// - 平文 env 変数があれば例外（fail-closed）
// - シークレット名 env がなければ undefined（呼び出し元の「未設定」判定に任せる）
// - シークレット名があれば Key Vault から取得（取得失敗は例外）
export async function resolveAuthSecret(input: {
  backend: ReturnType<typeof secretBackendFromEnv>;
  name: AuthSecretName;
  env: Record<string, string | undefined>;
  providerFactory?: SecretProviderFactory;
}): Promise<string | undefined> {
  const plaintext = nonEmpty(input.env[input.name]);
  if (input.backend === 'db') {
    return plaintext;
  }
  if (plaintext !== undefined) {
    throw new Error(
      `AGENTSTACK_SECRET_BACKEND=azure-keyvault では平文の ${input.name} を使用できません。` +
      `秘密値は Key Vault に保管し、${SECRET_REF_ENV_BY_NAME[input.name]} にシークレット名を設定してください。`,
    );
  }
  const secretRef = (nonEmpty(input.env[SECRET_REF_ENV_BY_NAME[input.name]]) ?? '').trim();
  if (secretRef === '') return undefined;
  const { createAzureKeyVaultProvider } = await import('./secret-backend');
  const provider = await (input.providerFactory ?? createAzureKeyVaultProvider)(input.env);
  return provider.getSecret(secretRef);
}

// 認証4変数をまとめて解決する。azure-keyvault モードでは解決結果を
// env 名 → 値のマップで返す（未設定のシークレットはマップに含まれない）。
export async function authSecretsFromKeyVault(input: {
  env: Record<string, string | undefined>;
  providerFactory?: SecretProviderFactory;
}): Promise<Partial<Record<AuthSecretName, string>>> {
  const backend = secretBackendFromEnv(input.env);
  if (backend === 'db') {
    // db モードでは従来動作（env 平文を直接読む）。解決処理は行わない。
    return {};
  }
  const names = Object.keys(SECRET_REF_ENV_BY_NAME) as AuthSecretName[];
  const values = await Promise.all(
    names.map((name) => resolveAuthSecret({ backend, name, env: input.env, providerFactory: input.providerFactory })),
  );
  const resolved: Partial<Record<AuthSecretName, string>> = {};
  for (const [index, name] of names.entries()) {
    const value = values[index];
    if (value !== undefined) resolved[name] = value;
  }
  return resolved;
}

// ---- Next.js 経路のキャッシュ ----
// env には秘密値を書かない方針（contracts/environment-contract.json）のため、
// 解決結果はモジュール内のキャッシュに保持し、auth.ts の同期 accessor から読む。
const resolvedAuthSecrets: Partial<Record<AuthSecretName, string>> = {};
let authSecretsLoaded = false;

/** azure-keyvault モードで認証4変数を解決してキャッシュする（初回のみ Key Vault にアクセス）。 */
export async function ensureAuthSecrets(
  providerFactory?: SecretProviderFactory,
): Promise<void> {
  if (authSecretsLoaded) return;
  const env = process.env;
  if (secretBackendFromEnv(env) === 'db') {
    // db モードでは何もしない（従来どおり env 平文を auth.ts が読む）。
    authSecretsLoaded = true;
    return;
  }
  const resolved = await authSecretsFromKeyVault({ env, providerFactory });
  for (const [name, value] of Object.entries(resolved)) {
    resolvedAuthSecrets[name as AuthSecretName] = value;
  }
  authSecretsLoaded = true;
}

/** 解決済みキャッシュの読み取り（未解決・db モードでは undefined）。テスト用リセット付き。 */
export function cachedAuthSecret(name: AuthSecretName): string | undefined {
  return resolvedAuthSecrets[name];
}

/**
 * 平文 env 変数を認証変数の値として使えるかどうか（fail-closed ゲート）。
 * db モード（既定）では true。azure-keyvault モードでは常に false にする:
 * 解決失敗時やキャッシュ未設定時に env 平文フォールバックで認証が通る（fail-open）のを防ぐため。
 */
export function authPlaintextAllowed(): boolean {
  return secretBackendFromEnv(process.env) === 'db';
}

export function cachedAuthSecretsLoaded(): boolean {
  return authSecretsLoaded;
}

/** テスト専用: キャッシュをリセットする。 */
export function resetAuthSecretsCacheForTest(): void {
  for (const name of Object.keys(resolvedAuthSecrets) as AuthSecretName[]) {
    delete resolvedAuthSecrets[name];
  }
  authSecretsLoaded = false;
}