// CD 事前検証（preflight）— Issue #163 §5 / docs/design-cd-pipeline.md §5。
//
// 背景:
// デプロイ（およびイメージリリース）の前提は「対象 SHA でフル CI が actually green
// だったこと」である。#157 の実測の通り、GitHub Actions のラン結論が success でも
// 必須ジョブが skipped であり得るため、「ランが完了した」では不十分である。
//
// このスクリプトは対象 SHA の ci.yml ランを特定し、必須ジョブ（ci-run-audit.ts の
// REQUIRED_JOB_NAMES と同期）がすべて success であることを要求する。
// - skipped は不可（run-audit と異なり --allow-skipped を持たない: #163 の要求は
//   「スキップでなく actually green」であり、許容経路を設けない）。
// - cancelled / 失敗 / 未実行 / ラン無し / 完了ラン未存在もすべて fail（安全側）。
// - 同一 SHA に対して複数ラン（push・schedule・再実行など）が存在する場合、
//   最新の完了済みラン 1 件を監査対象とする。
//
// 使い方:
//   node --import tsx scripts/cd-preflight.ts check --sha <40-hex> [--repo owner/name]
//   node --import tsx scripts/cd-preflight.ts validate --sha <40-hex> --digest sha256:<64-hex>
//     （デプロイ入力の形式検証のみ。API 呼び出しなし。deploy.yml の resolve ジョブが利用する。）
//
// 環境変数:
//   GITHUB_REPOSITORY  既定リポジトリ（owner/name）
//   GH_TOKEN           gh CLI 認証（Actions では github.token）
//
// 判定ロジックは ci-run-audit.ts の純関数（auditRunJobs / collectRunJobs /
// REQUIRED_JOB_NAMES）を再利用し、必須ジョブ定義のドリフトを構造的に防止する。
// GitHub API 照合のみで完結する（シークレットも Azure 資格情報も渡さない）。

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REQUIRED_JOB_NAMES,
  JOBS_PAGE_SIZE,
  auditRunJobs,
  collectRunJobs,
  type AuditJobInfo,
} from './ci-run-audit';

// ---------------------------------------------------------------------------
// 純粋ロジック（単体テスト対象: scripts/cd-preflight.test.ts）
// ---------------------------------------------------------------------------

/** デプロイで受理するイメージ digest 形式: sha256:<64-hex>（tag 参照は拒否）。 */
const IMAGE_DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

/** 40 文字の小文字 16 進 SHA か（workflow_dispatch 入力の検証にも使う）。 */
export function isValidSha(sha: string): boolean {
  return /^[a-f0-9]{40}$/.test(sha);
}

/**
 * イメージ digest が昇格形式（sha256:<64-hex>）か。
 * tag 参照（:latest 等）・短縮 digest・registry 付き参照は false（#163: tag 昇格禁止）。
 */
export function isValidImageDigest(digest: string): boolean {
  return IMAGE_DIGEST_PATTERN.test(digest);
}

/** ラン一覧の最小情報（API から newest-first で渡す）。 */
export interface PreflightRunInput {
  id: number;
  status: string;
}

export type PreflightRunSelection =
  | { kind: 'no-runs' }
  | { kind: 'in-progress'; runIds: number[] }
  | { kind: 'ready'; runId: number };

/**
 * 監査対象ランを選ぶ。runs は新しい順。
 * - 完了済みランがあれば最新の 1 件（ready）。
 * - 完了済みランがなく進行中ランのみなら in-progress（fail 判定材料）。
 * - ランが一切なければ no-runs（fail 判定材料）。
 */
export function selectPreflightRun(runs: PreflightRunInput[]): PreflightRunSelection {
  if (runs.length === 0) return { kind: 'no-runs' };
  const firstCompleted = runs.find((r) => r.status === 'completed');
  if (firstCompleted !== undefined) return { kind: 'ready', runId: firstCompleted.id };
  return { kind: 'in-progress', runIds: runs.map((r) => r.id) };
}

export interface PreflightCheckOptions {
  mode: 'check';
  sha: string;
  repo: string;
}

export interface PreflightValidateOptions {
  mode: 'validate';
  sha: string;
  digest: string;
}

export type PreflightCliOptions = PreflightCheckOptions | PreflightValidateOptions;

export type PreflightEnv = Record<string, string | undefined>;

// 朝間バッチ T1 PR-B（#153 実測）: AI レビュワー指名で defer を観測する。
export function parsePreflightArgs(argv: string[], env: PreflightEnv = process.env): PreflightCliOptions {
  const mode = argv[0];
  if (mode === 'validate') {
    const opts: { mode: 'validate'; sha: string; digest: string } = {
      mode,
      sha: '',
      digest: '',
    };
    for (let i = 1; i < argv.length; i++) {
      const a = argv[i];
      if (a === '--sha') opts.sha = argv[++i] ?? '';
      else if (a === '--digest') opts.digest = argv[++i] ?? '';
      else throw new Error(`不明な引数: ${a}`);
    }
    if (!isValidSha(opts.sha)) {
      throw new Error(
        `validate モードには --sha <40-hex>（小文字 16 進）が必要です: '${opts.sha || '(未指定)'}'`,
      );
    }
    if (!isValidImageDigest(opts.digest)) {
      throw new Error(
        `image_digest は昇格形式（sha256:<64-hex>）である必要があります: '${opts.digest || '(未指定)'}'（tag 参照は不可）`,
      );
    }
    return opts;
  }
  if (mode !== 'check') {
    throw new Error(`mode は check / validate: ${mode ?? '(未指定)'}`);
  }
  const opts: PreflightCliOptions = {
    mode,
    sha: '',
    repo: env.GITHUB_REPOSITORY ?? '',
  };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--sha') opts.sha = argv[++i] ?? '';
    else if (a === '--repo') opts.repo = argv[++i] ?? '';
    else throw new Error(`不明な引数: ${a}`);
  }
  if (!isValidSha(opts.sha)) {
    throw new Error(
      `check モードには --sha <40-hex>（小文字 16 進）が必要です: '${opts.sha || '(未指定)'}'`,
    );
  }
  if (!opts.repo) {
    throw new Error(
      'リポジトリを解決できません。--repo owner/name か GITHUB_REPOSITORY を指定してください。',
    );
  }
  return opts;
}

// ---------------------------------------------------------------------------
// gh CLI ラッパー（Action 外でも GH_TOKEN があれば動作する）
// ---------------------------------------------------------------------------

function ghJson<T>(args: string[]): T {
  const out = execFileSync('gh', args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(out) as T;
}

/** 対象 SHA の ci.yml ラン一覧（新しい順・ci.yml のみ。他ワークフローのランは対象外）。 */
function fetchRunsForSha(repo: string, sha: string): PreflightRunInput[] {
  const page = ghJson<{ workflow_runs?: Array<{ id: number; status: string }> }>([
    'api',
    `repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=${JOBS_PAGE_SIZE}`,
  ]);
  return (page.workflow_runs ?? []).map((r) => ({ id: r.id, status: r.status }));
}

function fetchRunJobs(repo: string, runId: number): AuditJobInfo[] {
  return collectRunJobs((page) =>
    ghJson<{ jobs: AuditJobInfo[] }>([
      'api',
      `repos/${repo}/actions/runs/${runId}/jobs?per_page=${JOBS_PAGE_SIZE}&page=${page}&filter=latest`,
    ]),
  );
}

function appendSummary(markdown: string): void {
  const target = process.env.GITHUB_STEP_SUMMARY;
  if (target) appendFileSync(target, markdown + '\n');
}

export interface PreflightResult {
  ok: boolean;
  runId: number | null;
  problems: string[];
}

/** 事前検証本体（API 照合）。ok=false のとき problems に失敗理由を持つ。 */
export function runPreflight(repo: string, sha: string): PreflightResult {
  const runs = fetchRunsForSha(repo, sha);
  const selection = selectPreflightRun(runs);
  if (selection.kind === 'no-runs') {
    return {
      ok: false,
      runId: null,
      problems: [`SHA ${sha} のランが見つかりません（CI が実行された証拠が必要です）。`],
    };
  }
  if (selection.kind === 'in-progress') {
    return {
      ok: false,
      runId: null,
      problems: [
        `SHA ${sha} に完了済みランがありません（進行中: ${selection.runIds.join(', ')}）。CI 完了後に再実行してください。`,
      ],
    };
  }
  const jobs = fetchRunJobs(repo, selection.runId);
  const decision = auditRunJobs(jobs, { allowSkipped: false });
  const problems = decision.findings.map(
    (f) => `${f.job}: ${f.status}${f.conclusion !== null ? ` / ${f.conclusion}` : ''}`,
  );
  return { ok: decision.ok, runId: selection.runId, problems };
}

function runCheck(opts: PreflightCheckOptions): void {
  console.log(
    `[cd-preflight] sha ${opts.sha}: 必須ジョブ ${REQUIRED_JOB_NAMES.length} 件を照合（skipped 不可）`,
  );
  const result = runPreflight(opts.repo, opts.sha);
  if (result.runId !== null) {
    console.log(`[cd-preflight] 監査対象ラン: ${result.runId}`);
  }
  if (!result.ok) {
    for (const problem of result.problems) {
      console.error(`[cd-preflight] FAIL: ${problem}`);
    }
    appendSummary(
      [
        '## CD preflight: **失敗**',
        '',
        `- 対象 SHA: \`${opts.sha}\``,
        ...(result.runId !== null ? [`- 監査対象ラン: ${result.runId}`] : []),
        ...result.problems.map((p) => `- ${p}`),
      ].join('\n'),
    );
    process.exit(1);
  }
  console.log(`[cd-preflight] PASS: 必須ジョブがすべて success（actually green）`);
  appendSummary(
    [
      '## CD preflight: **合格**',
      '',
      `- 対象 SHA: \`${opts.sha}\``,
      `- 監査対象ラン: ${result.runId}`,
      `- 必須ジョブ ${REQUIRED_JOB_NAMES.length} 件がすべて success`,
    ].join('\n'),
  );
}

// 直接実行された場合のみ CLI を動かす（vitest から import しても副作用なし）。
if (
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  try {
    const opts = parsePreflightArgs(process.argv.slice(2));
    if (opts.mode === 'validate') {
      console.log(
        `[cd-preflight] validate OK: sha=${opts.sha} digest=${opts.digest}`,
      );
    } else {
      runCheck(opts);
    }
  } catch (error) {
    console.error(`[cd-preflight] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}