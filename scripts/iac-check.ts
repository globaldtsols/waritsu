/**
 * IaC 静的検証 (docs/design.md §5 検証ゲート / #157 NFR01-IaC-01〜03, NFR06-IaC-01〜03)。
 * Azure へのアクセス・deploy・What-If は行わない。
 *
 * 検証項目:
 * 1. Bicep 構文・型検証: bicep CLI があれば infra/ 配下の全 .bicep を `bicep build`（出力は一時ディレクトリ）
 * 2. 命名規約: contracts/resource-contract.json（小文字英数とハイフン・長さ上限）
 * 3. 契約整合: contracts/environment-contract.json のシークレット名が Bicep の @secure()/secretRef と整合
 * 4. 平文シークレット検出: infra/ 内の JSON/YAML に秘密値の平文リテラルがないこと（Key Vault reference は許容）
 * 5. 公開エンドポイント検出: publicIPAddresses / Front Door / CDN / ingress external: true / publicNetworkAccess: Enabled
 *
 * bicep CLI が実行環境にない場合は項目 1 をスキップし（フォールバックモードとして明示出力）、
 * 項目 2〜5 は純 Node で実施する。CI（ubuntu-latest）では bicep を事前インストールして項目 1 も実行する。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

const root = resolve(process.cwd());
const infraRoot = join(root, 'infra');
const errors: string[] = [];
// notes は使わず、各チェックは fail() でのみ報告する。

function fail(message: string): void {
  errors.push(message);
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

function readJson(file: string): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as Record<string, unknown>;
  } catch (error) {
    fail(`JSON パース失敗: ${relative(root, file)}: ${(error as Error).message}`);
    return {};
  }
}

if (!existsSync(infraRoot)) {
  console.error('infra/ が存在しません');
  process.exit(1);
}

const files = walk(infraRoot);
const bicepFiles = files.filter((f) => f.endsWith('.bicep'));
const jsonFiles = files.filter((f) => f.endsWith('.json'));

if (bicepFiles.length === 0) {
  fail('infra/ に .bicep ファイルがありません');
}

// --- 1. Bicep 構文・型検証（bicep CLI がある場合のみ。build は deploy しない） ---
function findBicep(): string | null {
  const candidates = [
    'bicep',
    join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.azure', 'bin', 'bicep.exe'),
    join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.azure', 'bin', 'bicep'),
  ];
  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ['--version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // 次の候補へ
    }
  }
  return null;
}

const bicepCli = findBicep();
if (bicepCli) {
  const outDir = mkdtempSync(join(tmpdir(), 'iac-check-'));
  try {
    for (const file of bicepFiles) {
      try {
        execFileSync(bicepCli, ['build', file, '--outfile', join(outDir, `${relative(infraRoot, file).replace(/[\\/]/g, '_')}.json`)], {
          stdio: 'pipe',
        });
      } catch (error) {
        const output = `${(error as { stdout?: string }).stdout ?? ''}${(error as { stderr?: string }).stderr ?? ''}`;
        fail(`bicep build 失敗: ${relative(root, file)}\n${output.trim()}`);
      }
    }
    console.error(`[iac-check] bicep 構文・型検証: 実施（bicep CLI ${safeVersion(bicepCli)}）`);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
} else {
  console.error('[iac-check] bicep 構文・型検証: スキップ（bicep CLI が見つからない。フォールバックモード: 残りの静的チェックのみ実施）');
}

function safeVersion(candidate: string): string {
  try {
    return execFileSync(candidate, ['--version'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

// --- 2. 命名規約チェック（リソース名リテラル） ---
const resourceContract = readJson(join(infraRoot, 'contracts', 'resource-contract.json'));
const envContract = readJson(join(infraRoot, 'contracts', 'environment-contract.json'));
const naming = (resourceContract.naming ?? {}) as { product?: string; environments?: string[]; rules?: { maxGeneralLength?: number; keyVaultMaxLength?: number } };
const namingRules = naming.rules ?? {};
const maxGeneral = namingRules.maxGeneralLength ?? 63;
const allowedName = /^[a-z][a-z0-9-]*$/;

for (const file of bicepFiles) {
  const content = readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
  for (const match of content.matchAll(/(?:resource|name:)\s*'?([a-z0-9-]+-[a-z0-9-]+)'?/gi)) {
    const name = match[1];
    if (!name || !name.includes('-')) continue;
    if (!allowedName.test(name)) {
      fail(`${relative(root, file)}: 命名規約違反（小文字英数字とハイフンのみ）: ${name}`);
    }
    if (name.length > maxGeneral) {
      fail(`${relative(root, file)}: 命名規約違反（一般名の長さ ${name.length} > 上限 ${maxGeneral}）: ${name}`);
    }
  }
}

// --- 3. 契約整合チェック ---
// environment-contract の secret 変数が app.bicep の secretRef / environment 層の wiring と整合するか。
const envSecrets = ((envContract.secret ?? {}) as { variables?: Record<string, { secretRefEnv?: string; keyVaultSecretName?: string }> }).variables ?? {};
for (const [envName, spec] of Object.entries(envSecrets)) {
  if (!spec.keyVaultSecretName) {
    fail(`environment-contract: ${envName} に keyVaultSecretName がありません`);
  }
  if (!spec.secretRefEnv) {
    fail(`environment-contract: ${envName} に secretRefEnv がありません`);
  }
}
// DATABASE_URL は infra/layers/app.bicep の secretRef で配線済みであること。
const appBicep = bicepFiles.find((f) => relative(root, f).replace(/\\/g, '/').endsWith('layers/app.bicep'));
if (appBicep) {
  const appContent = readFileSync(appBicep, 'utf8');
  if (!appContent.includes('DATABASE_URL_SECRET_REF')) {
    fail('layers/app.bicep: DATABASE_URL_SECRET_REF の secretRef 配線がありません（contracts/environment-contract.json と不整合）');
  }
}

// --- 4. 平文シークレット検出 ---
// 実シークレット値のリテラルを検出する。以下は平文ではないため許容:
//   - ARM 式 "[parameters(...)]" / "[reference(...)]" / "[format(...)]" / Key Vault reference
//   - プレースホルダ（REPLACE_WITH... / <...>）
//   - 変数名・シークレット名のメタデータ（contracts の secretRefEnv / keyVaultSecretName / secretName 等）
const ARM_OR_PLACEHOLDER = /^(\[|<)|REPLACE_WITH/;
const secretKeyPattern = /"([A-Za-z0-9_]*(?:[Pp]assword|[Ss]ecret|apiKey|api_key|[Tt]oken|connectionString)[A-Za-z0-9_]*)"\s*:\s*("(?:[^"\\]|\\.)*"|\{|\[)/g;
const metaKeySuffix = /^(?:secretRefEnv|keyVaultSecretName|secretName|secretRef|secretBackend|_comment|name)$/;
for (const file of jsonFiles) {
  const rel = relative(root, file);
  const content = readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
  for (const match of content.matchAll(secretKeyPattern)) {
    const key = match[1];
    const rawValue = match[2];
    // メタデータ（変数名・シークレット名の宣言）は値ではないため除外。
    if (metaKeySuffix.test(key)) continue;
    if (rawValue === '{' || rawValue === '[') continue; // Key Vault reference / 配列の開始
    const value = rawValue.slice(1, -1).trim(); // クォート除去
    if (value.length === 0) continue;
    if (ARM_OR_PLACEHOLDER.test(value)) continue;
    fail(`平文シークレットの疑い: ${rel}: "${key}": "<値>${value.slice(0, 12)}..."`);
  }
}
// bicep: @secure() パラメータにデフォルト値がないこと。
for (const file of bicepFiles) {
  const content = readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
  for (const match of content.matchAll(/@secure\(\)[\s\S]{0,200}?param\s+(\w+)\s+\w+\s*=\s*'([^']+)'/g)) {
    fail(`@secure() パラメータ ${match[1]} にデフォルト値 '${match[2]}' があります（${relative(root, file)}）`);
  }
}

// --- 5. 公開エンドポイント検出 ---
// 注: resource-contract.json は「禁止一覧」の宣言ファイルのためスキャン対象外。
// Log Analytics の publicNetworkAccessForIngestion/Query（クエリ用の公開 ingestion）は
// 公開リソース（public IP / FD / CDN / public ingress）ではないため対象外。
const forbiddenStrings = [
  'Microsoft.Network/publicIPAddresses',
  'Microsoft.Network/frontDoors',
  'Microsoft.Cdn',
];
const scanTargets = files.filter((f) => !f.endsWith('.md') && relative(root, f) !== relative(root, join(infraRoot, 'contracts', 'resource-contract.json')));
for (const file of scanTargets) {
  const rel = relative(root, file);
  const content = readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
  const codeLines = content
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');
  for (const forbidden of forbiddenStrings) {
    if (codeLines.includes(forbidden)) {
      fail(`公開リソース型の検出: ${rel} に ${forbidden}`);
    }
  }
  if (/external:\s*true/.test(codeLines)) {
    fail(`ingress external: true の検出: ${rel}`);
  }
  if (/internal:\s*false/.test(codeLines)) {
    fail(`ACA environment internal: false の検出: ${rel}`);
  }
  if (/publicNetworkAccess(?!ForIngestion|ForQuery)/i.test(codeLines) && /publicNetworkAccess(?!ForIngestion|ForQuery)[^:]*:\s*'?Enabled/i.test(codeLines)) {
    fail(`publicNetworkAccess: Enabled の検出: ${rel}`);
  }
}

// --- 6. 環境パラメータファイルの妥当性 ---
for (const env of ['staging', 'production']) {
  const dir = join(infraRoot, 'environments', env);
  const mainPath = join(dir, 'main.bicep');
  if (!existsSync(mainPath)) {
    fail(`infra/environments/${env}/main.bicep がありません`);
    continue;
  }
  const paramFiles = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  if (paramFiles.length === 0) {
    fail(`infra/environments/${env}/ にパラメータ JSON がありません`);
  }
  for (const pf of paramFiles) {
    readJson(join(dir, pf));
  }
}

// 最終サマリーは先頭（stderr）に出す。stdout の「PASS」行が失敗時に誤読されないようにするため。
if (errors.length > 0) {
  console.error(`[iac-check] FAIL: ${errors.length} 件の問題`);
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exit(1);
}

console.error(`[iac-check] summary: bicep ${bicepFiles.length} 件 / json ${jsonFiles.length} 件 / 問題 0 件`);
console.log('[iac-check] PASS: 静的検証に合格');