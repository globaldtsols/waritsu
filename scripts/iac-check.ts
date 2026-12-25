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
 * 6. 環境パラメータファイルの妥当性: 環境ごとの main.bicep とパラメータ JSON の存在・パース
 * 7. イメージ昇格形式（#163 §2）: 契約 image 節（promotion=digest）に従い、環境 main.json の
 *    containerImage が <registry>/<repository>@sha256:<64-hex>（またはプレースホルダ）形式であること。
 *    tag 参照は禁止。
 * 8. 費用推定の網羅性（#161 §2.1）: docs/runbook-cost-estimate.md の推定式表が
 *    infra/layers/*.bicep のリソース種別（Microsoft.*）と Key Vault 契約（Microsoft.KeyVault）を網羅すること。
 *    C1〜C7 各項目に推定式（SKU 候補 × 単価 × 数量）があること。
 *
 * bicep CLI が実行環境にない場合は項目 1 をスキップし（フォールバックモードとして明示出力）、
 * 項目 2〜7 は純 Node で実施する。CI（ubuntu-latest）では bicep を事前インストールして項目 1 も実行する。
 * 本チェックは V1〜V6 事前チェック（docs/runbook-iac-execution.md §3.1）の静的検証側の正本。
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

// --- 7. イメージ昇格形式の検証（Issue #163 §2 / resource-contract.json image 節） ---
// 環境 main.json の containerImage は <registry>/<repository>@sha256:<64-hex> の
// digest 昇格形式（または REPLACE_WITH_DIGEST プレースホルダ）でなければならない。
// tag 参照（例: ghcr.io/owner/repo:latest）は「build-once・immutable digest 昇格」
// （deploy.yml / image-release.yml と同じポリシー）に反するため禁止する。
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const imageContract = (resourceContract.image ?? {}) as {
  promotion?: string;
  registry?: string;
  repository?: string;
};
if (imageContract.promotion !== 'digest') {
  fail(
    `resource-contract.json: image.promotion が "digest" ではありません: ${String(imageContract.promotion)}（昇格方式の変更は設計判断が必要。docs/design-cd-pipeline.md §3）`,
  );
}
if (!imageContract.registry || !imageContract.repository) {
  fail('resource-contract.json: image.registry / image.repository がありません');
} else {
  const expectedPrefix = `${imageContract.registry}/${imageContract.repository}@sha256:`;
  const containerImagePattern = new RegExp(
    `^${escapeRegExp(expectedPrefix)}(REPLACE_WITH_DIGEST|[a-f0-9]{64})$`,
  );
  for (const env of ['staging', 'production']) {
    const paramPath = join(infraRoot, 'environments', env, `${env}.main.json`);
    if (!existsSync(paramPath)) {
      // main.bicep / パラメータ JSON の欠落は項目 6 が報告済み。ここでは二重報告しない。
      continue;
    }
    const params = readJson(paramPath);
    const entries = (params.parameters ?? {}) as Record<string, { value?: unknown }>;
    const containerImage = entries.containerImage;
    if (!containerImage) {
      fail(`${relative(root, paramPath)}: parameters.containerImage がありません（main.bicep が必須パラメータ）`);
      continue;
    }
    const value = typeof containerImage.value === 'string' ? containerImage.value : '';
    if (!containerImagePattern.test(value)) {
      fail(
        `${relative(root, paramPath)}: containerImage が digest 昇格形式（${expectedPrefix}<64-hex> またはプレースホルダ）ではありません: ${value}`,
      );
    }
  }
}

// --- 8. 費用推定の網羅性チェック（#161 §2.1） ---
// docs/runbook-cost-estimate.md の推定式表が、infra/layers/*.bicep のリソース種別
// （Microsoft.* プレフィックス）と Key Vault 契約（Microsoft.KeyVault）を網羅すること。
// C1〜C7 各項目に推定式（SKU 候補 × 単価 × 数量）があること。
const layerBicepFiles = bicepFiles.filter((f) => relative(root, f).replace(/\\/g, '/').startsWith('infra/layers/'));
const layerResourcePrefixes = new Set<string>();
for (const file of layerBicepFiles) {
  for (const match of readFileSync(file, 'utf8').matchAll(/'(Microsoft\.[^'/]+)/g)) {
    layerResourcePrefixes.add(match[1]);
  }
}
const costEstimatePath = join(root, 'docs', 'runbook-cost-estimate.md');
if (!existsSync(costEstimatePath)) {
  fail('docs/runbook-cost-estimate.md がありません（費用推定の網羅性チェック対象）');
} else {
  const costDoc = readFileSync(costEstimatePath, 'utf8');
  const section21 = costDoc.split(/^### 2\.1 /m)[1]?.split(/^## /m)[0] ?? '';
  if (!section21) {
    fail('docs/runbook-cost-estimate.md に §2.1 推定式の節がありません');
  }
  for (const prefix of layerResourcePrefixes) {
    if (!section21.includes(prefix)) {
      fail(`docs/runbook-cost-estimate.md §2.1: リソース種別 ${prefix}（infra/layers/*.bicep）の推定式がありません`);
    }
  }
  if (!/Microsoft\.KeyVault/.test(section21) && !/keyVault/.test(section21)) {
    fail('docs/runbook-cost-estimate.md §2.1: Key Vault 契約（Microsoft.KeyVault / keyVault）の推定式がありません');
  }
  for (const id of ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7']) {
    const row = section21.split('\n').find((line) => line.includes(`| ${id} `) || line.includes(`| ${id} |`));
    if (!row) {
      fail(`docs/runbook-cost-estimate.md §2.1: ${id} の行がありません`);
    } else if (!row.includes('×') || !/推測/.test(row)) {
      fail(`docs/runbook-cost-estimate.md §2.1: ${id} に推定式（SKU 候補 × 単価 × 数量）または推測ラベルがありません: ${row.trim()}`);
    }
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