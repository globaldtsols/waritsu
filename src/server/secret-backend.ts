// Issue #94（PO 指示 2026-12-05/06）: API キーなど秘密値の保管先バックエンド。
// - 'db'（既定）: 従来どおり admin_settings テーブル（ローカル Compose 開発向け。PO 承認済み）
// - 'azure-keyvault': DB にはシークレット名（参照）のみを保存し、秘密値本体は
//   Azure Key Vault から起動時に取得する（PO 決定: まず Azure Key Vault 対応、
//   他の PaaS は後続計画）。Azure SDK は動的 import し、db モードでは読み込まない。
// このモジュールは DB に接続しない（テストは fake provider を注入する）。
export type SecretBackend = 'db' | 'azure-keyvault';

export type SecretProvider = {
  // 名前（シークレット名）で秘密値を取得する。値がなければ例外。
  getSecret(name: string): Promise<string>;
};

export type SecretProviderFactory = (env: Record<string, string | undefined>) => Promise<SecretProvider>;

// AGENTSTACK_SECRET_BACKEND の解釈。未設定・'db' は従来動作、未知の値は fail-fast。
export function secretBackendFromEnv(env: Record<string, string | undefined>): SecretBackend {
  const raw = (env.AGENTSTACK_SECRET_BACKEND ?? '').trim().toLowerCase();
  if (raw === '' || raw === 'db') return 'db';
  if (raw === 'azure-keyvault') return 'azure-keyvault';
  throw new Error('AGENTSTACK_SECRET_BACKEND must be one of: db, azure-keyvault');
}

// Azure Key Vault provider。認証は DefaultAzureCredential（マネージド ID を優先。
// 2026-11-28 決定「本番 = Azure Key Vault + マネージド ID」に整合）。
export const createAzureKeyVaultProvider: SecretProviderFactory = async (env) => {
  const vaultUrl = (env.AGENTSTACK_KEY_VAULT_URL ?? '').trim();
  if (!/^https:\/\//.test(vaultUrl)) {
    throw new Error('AGENTSTACK_KEY_VAULT_URL must be an https:// URL when AGENTSTACK_SECRET_BACKEND=azure-keyvault');
  }
  const [{ DefaultAzureCredential }, { SecretClient }] = await Promise.all([
    import('@azure/identity'),
    import('@azure/keyvault-secrets'),
  ]);
  const client = new SecretClient(vaultUrl, new DefaultAzureCredential());
  return {
    async getSecret(name: string): Promise<string> {
      const secret = await client.getSecret(name);
      if (!secret.value) throw new Error(`Key Vault secret '${name}' has no value`);
      return secret.value;
    },
  };
};

// 空白のみの値は未設定とみなす（strataEnvFromProcessEnv の trim 意味と揃える）。
const nonEmpty = (value?: string): string | undefined =>
  value !== undefined && value.trim() !== '' ? value : undefined;

// 起動時 API キー解決（worker/管理系起動の純粋部分。provider は注入可能でテストする）。
// fail-closed 方針:
// - db モード: stored ?? env の平文（従来動作）。
// - azure-keyvault モード: 平文（DB・env とも）は禁止（PO 決定: 秘密値は DB に入れない）。
//   シークレット名（stored ?? env）を Key Vault から取得。未取得・取得失敗は例外。
export async function resolveStartupApiKey(input: {
  backend: SecretBackend;
  storedApiKey?: string;
  storedSecretRef?: string;
  envApiKey?: string;
  envSecretRef?: string;
  env: Record<string, string | undefined>;
  providerFactory?: SecretProviderFactory;
}): Promise<string | undefined> {
  const storedApiKey = nonEmpty(input.storedApiKey);
  const envApiKey = nonEmpty(input.envApiKey);
  if (input.backend === 'db') {
    return storedApiKey ?? envApiKey;
  }
  const plaintextSource = storedApiKey !== undefined
    ? 'admin_settings の strata.api_key'
    : envApiKey !== undefined ? 'AGENTSTACK_STRATA_API_KEY' : undefined;
  if (plaintextSource !== undefined) {
    throw new Error(
      `AGENTSTACK_SECRET_BACKEND=azure-keyvault では平文 API キーを${plaintextSource}から使用できません。` +
      '秘密値は Key Vault に保管し、strata.api_key_secret_ref（または AGENTSTACK_STRATA_API_KEY_SECRET_REF）にシークレット名を設定してください。',
    );
  }
  const secretRef = (nonEmpty(input.storedSecretRef) ?? nonEmpty(input.envSecretRef) ?? '').trim();
  if (secretRef === '') {
    throw new Error(
      'AGENTSTACK_SECRET_BACKEND=azure-keyvault では API キーのシークレット名（strata.api_key_secret_ref / AGENTSTACK_STRATA_API_KEY_SECRET_REF）が必須です。',
    );
  }
  const provider = await (input.providerFactory ?? createAzureKeyVaultProvider)(input.env);
  return provider.getSecret(secretRef);
}

// 起動時 Cloudflare Access クライアント シークレット解決（Issue #159(a)）。
// fail-closed 方針は API キー（resolveStartupApiKey）と同一:
// - db モード: stored ?? env の平文（従来動作。ローカル開発は PO 承認済み）。
// - azure-keyvault モード: 平文（DB・env とも）は禁止。
//   シークレット名（stored ?? env）を Key Vault から取得。取得失敗は例外。
// Access クライアントは任意設定なので、秘密値・参照とも未設定の場合は
// undefined を返す（ID/シークレットの両方または両なしルールは呼び出し元が強制）。
export async function resolveStartupAccessClientSecret(input: {
  backend: SecretBackend;
  storedSecret?: string;
  storedSecretRef?: string;
  envSecret?: string;
  envSecretRef?: string;
  env: Record<string, string | undefined>;
  providerFactory?: SecretProviderFactory;
}): Promise<string | undefined> {
  const storedSecret = nonEmpty(input.storedSecret);
  const envSecret = nonEmpty(input.envSecret);
  if (input.backend === 'db') {
    return storedSecret ?? envSecret;
  }
  const plaintextSource = storedSecret !== undefined
    ? 'admin_settings の strata.access_client_secret'
    : envSecret !== undefined ? 'AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET' : undefined;
  if (plaintextSource !== undefined) {
    throw new Error(
      `AGENTSTACK_SECRET_BACKEND=azure-keyvault では平文の Access クライアント シークレットを${plaintextSource}から使用できません。` +
      '秘密値は Key Vault に保管し、strata.access_client_secret_ref（または AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET_REF）にシークレット名を設定してください。',
    );
  }
  const secretRef = (nonEmpty(input.storedSecretRef) ?? nonEmpty(input.envSecretRef) ?? '').trim();
  if (secretRef === '') return undefined; // 未設定（pair ルールは呼び出し元が判定）
  const provider = await (input.providerFactory ?? createAzureKeyVaultProvider)(input.env);
  return provider.getSecret(secretRef);
}
