// CI ゲート判定（#153 CI ゲート判定・ポーリング）。#192 T2: docs/runbook-recovery.md 先頭是正に伴うゲート判定ファイルの触発（コメントのみ・判定ロジック不変）。
//
// 設計（docs/development-guidelines.md の強制機構拡張および ci.yml 参照）:
// - AI レビュワー（Copilot / Devin 等）が指名された PR は、全レビュースレッドが
//   resolved かつ未処理 CHANGES_REQUESTED が無いようになってからフル CI を実行する。
// - AI レビュワー未指名の PR は従来どおり即時実行（pull_request イベントで判定）。
// - docs のみ変更の PR はスキップ。
// - GitHub に「レビュースレッド解決」のワークフローイベントは無いため、
//   ci-review-poll.yml が時間的にポーリングし、解決を検知したら ci.yml を dispatch する。
//
// 使い方:
//   node --import tsx scripts/ci-gate.ts check --pr <n> [--repo owner/name] [--force] [--stall-hours <h>]
//   node --import tsx scripts/ci-gate.ts poll [--repo owner/name] [--stall-hours <h>] [--dry-run]
//
// 環境変数:
//   GITHUB_REPOSITORY   既定リポジトリ（owner/name）
//   GH_TOKEN            gh CLI 認証（Actions では github.token）
//   AI_REVIEWER_LOGINS  AI レビュワー login 一覧（カンマ/改行区切り）。
//                       既定: copilot-pull-request-reviewer[bot],devin-ai-integration[bot]
//   CI_GATE_STALL_HOURS 停滞フォールバックのしきい値（時間）。既定 24。
//
// 注意: ci.yml の job 名（gate ジョブ）とワークフロー名（CI）は、poll モードの
// ラン分類（GATE_JOB_NAME / WORKFLOW_NAME 定数）と同期させること。

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------------------
// 純粋ロジック（単体テスト対象: scripts/ci-gate.test.ts）
// ---------------------------------------------------------------------------

export type CiGateReason =
  | 'non-pr-event'
  | 'forced'
  | 'docs-only'
  | 'no-ai-reviewer'
  | 'stall-fallback'
  | 'awaiting-ai-review'
  | 'unresolved-review-threads'
  | 'changes-requested'
  | 'review-resolved'
  /**
   * ワークフロー側のみの理由値: ci.yml のフォールバックステップがデフォルトブランチに
   * scripts/ci-gate.ts が無い期間に直接出力する。decideCiGate はこれを返さない
   * （判定ロジックは変えない）。
   */
  | 'bootstrap-script-absent';

export interface CiGateInput {
  /** トリガーイベントが pull_request か（schedule / push / dispatch 等は false）。 */
  isPullRequestEvent: boolean;
  /** workflow_dispatch の force 入力（ゲートを無視してフル実行）。 */
  force: boolean;
  /** 変更ファイルがdocs のみか。null は判定不能（スキップしない）。 */
  docsOnly: boolean | null;
  /** AI レビュワー login 一覧。 */
  aiReviewerLogins: string[];
  /** 現在レビューを依頼中のレビュワー login。 */
  requestedReviewerLogins: string[];
  /** レビューを submitted したユーザー login（Dismissed 含む）。 */
  reviewAuthorLogins: string[];
  /** 未 resolved のレビュースレッド数。 */
  unresolvedThreadCount: number;
  /** 未処理の CHANGES_REQUESTED があるか（reviewDecision）。 */
  changesRequestedOutstanding: boolean;
  /**
   * AI レビュワー指名（review_requested イベント）からの経過時間（時）。
   * timeline 起点で計算できない場合は null（停滞フォールバックは発火しない＝安全側）。
   */
  hoursSinceAiDesignation: number | null;
  /** 停滞とみなすしきい値（時）。 */
  stallHoursThreshold: number;
}

export interface CiGateDecision {
  runFull: boolean;
  reason: CiGateReason;
}

export const DEFAULT_AI_REVIEWER_LOGINS = [
  'copilot-pull-request-reviewer[bot]',
  'devin-ai-integration[bot]',
];

export const DEFAULT_STALL_HOURS = 24;

/** AI レビュワー login 一覧を解釈する（空エントリ・重複を除外）。 */
export function parseAiReviewerLogins(raw: string | undefined): string[] {
  if (raw === undefined || raw.trim().length === 0) {
    return [...DEFAULT_AI_REVIEWER_LOGINS];
  }
  const logins = raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (logins.length === 0) {
    // 「設定されたが有効な login を持たない」誤設定は失敗として顕在化させる
    // （既定に黙ってフォールバックすると、意図した上書きと打ち間違いが区別できない）。
    throw new Error(
      'AI_REVIEWER_LOGINS は設定されていますが有効な login がありません（カンマまたは改行区切りの一覧を指定してください）',
    );
  }
  return [...new Set(logins)];
}

/**
 * 設定値の出所。
 * `environment` は「環境変数として渡されている」（ci.yml と ci-review-poll.yml は
 * リポジトリ変数 `vars.*` を環境変数へ写すため、CI ではリポジトリ変数の反映を意味する）。
 * `command-line` は `--stall-hours` の明示指定。`default` は既定値へのフォールバック。
 */
export type CiGateConfigSource = 'environment' | 'command-line' | 'default';

export interface CiGateConfig {
  aiReviewerLogins: string[];
  aiReviewerLoginsSource: CiGateConfigSource;
  stallHours: number;
  stallHoursSource: CiGateConfigSource;
}

/**
 * ゲート設定の実効値と出所を解決する。
 * リポジトリ変数（`vars.AI_REVIEWER_LOGINS` / `vars.CI_GATE_STALL_HOURS`）が
 * 未定義の期間は既定値へフォールバックするが、運行情報として「明示設定」と
 * 「既定フォールバック」の区別が必要になるため出所も返す（判定は変えない）。
 */
export function resolveCiGateConfig(
  rawAiReviewerLogins: string | undefined,
  rawStallHours: string | undefined,
  stallHoursFromCli = false,
): CiGateConfig {
  const loginsConfigured =
    rawAiReviewerLogins !== undefined && rawAiReviewerLogins.trim().length > 0;
  const envStallHoursConfigured =
    rawStallHours !== undefined && (Number(rawStallHours) || 0) !== 0;
  return {
    aiReviewerLogins: parseAiReviewerLogins(rawAiReviewerLogins),
    aiReviewerLoginsSource: loginsConfigured ? 'environment' : 'default',
    stallHours: Number(rawStallHours ?? '') || DEFAULT_STALL_HOURS,
    stallHoursSource: stallHoursFromCli
      ? 'command-line'
      : envStallHoursConfigured
        ? 'environment'
        : 'default',
  };
}

/** 設定の実効値を 1 行（grep しやすい key=value）へ整形する。 */
export function formatCiGateConfig(
  config: CiGateConfig,
  stallHours: number = config.stallHours,
): string {
  return (
    `ai_reviewer_logins=${config.aiReviewerLogins.join(',')}` +
    ` ai_reviewer_logins_source=${config.aiReviewerLoginsSource}` +
    ` stall_hours=${stallHours}` +
    ` stall_hours_source=${config.stallHoursSource}`
  );
}

/** 変更ファイルが docs のみ（docs 配下または .md ファイル）か。判定不能は null。 */
export function isDocsOnlyChange(filenames: string[]): boolean | null {
  if (filenames.length === 0) return null;
  return filenames.every((f) => f.startsWith('docs/') || f.endsWith('.md'));
}

/** ゲート判定自体を変えるファイル（ワークフロー定義・判定ロジック）を含みますか。 */
const GATE_SENSITIVE_FILES = new Set(['scripts/ci-gate.ts', 'scripts/ci-run-audit.ts']);

export function touchesGateSensitiveFiles(filenames: string[]): boolean {
  return filenames.some(
    (f) => f.startsWith('.github/workflows/') || GATE_SENSITIVE_FILES.has(f),
  );
}

/**
 * open PR 一覧の `gh api --paginate` 出力（1 行 = 1 PR の JSON オブジェクト）を
 * PrMeta 一覧へ変換する。空行はスキップし、壊れた行は例外（黙って切り捨てない）。
 */
export function parseOpenPrList(out: string): PrMeta[] {
  return out
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as PrMeta);
}

/** poll モードの dispatch 対象外理由。 */
export type PollSkipReason =
  | 'base-not-main'
  | 'draft'
  | 'head-repo-deleted'
  | 'fork';

export const POLL_SKIP_LABELS: Record<PollSkipReason, string> = {
  'base-not-main': 'base が main 以外',
  draft: 'draft',
  'head-repo-deleted': 'head リポジトリ削除済み（dispatch 不可）',
  fork: 'fork PR（same-repo のみ対応）',
};

/** poll モードで PR をスキップする理由。null なら dispatch 候補。 */
export function pollSkipReason(pr: PrMeta, repo: string): PollSkipReason | null {
  if (pr.baseRefName !== 'main') return 'base-not-main';
  if (pr.isDraft) return 'draft';
  if (pr.headRepoFullName === null) return 'head-repo-deleted';
  if (pr.headRepoFullName !== repo) return 'fork';
  return null;
}

/**
 * フル CI を実行するかを判定する。判定順序:
 * 1. PR 系イベント以外 → 実行（non-pr-event）
 * 2. force 指定 → 実行（forced）
 * 3. docs のみ → スキップ（docs-only。AI 指名でもスキップが優先）
 * 4. AI レビュワー未指名・未レビュー → 実行（no-ai-reviewer。現状維持）
 * 5. AI 指名・未レビュー → 停滞（既定 24h）かつ未解決スレッドなし・CHANGES_REQUESTED なし
 *    なら実行（stall-fallback）。停滞していても人の指摘が残っていれば延期を優先する
 * 6. AI レビュー済み → 全スレッド resolved かつ CHANGES_REQUESTED 無ければ実行
 */
export function decideCiGate(input: CiGateInput): CiGateDecision {
  if (!input.isPullRequestEvent) {
    return { runFull: true, reason: 'non-pr-event' };
  }
  if (input.force) {
    return { runFull: true, reason: 'forced' };
  }
  if (input.docsOnly === true) {
    return { runFull: false, reason: 'docs-only' };
  }
  const aiLogins = new Set(input.aiReviewerLogins);
  const aiRequested = input.requestedReviewerLogins.some((l) => aiLogins.has(l));
  const aiReviewAuthors = input.reviewAuthorLogins.filter((l) => aiLogins.has(l));
  if (!aiRequested && aiReviewAuthors.length === 0) {
    // AI レビュワーがいない PR は従来どおり即時実行。
    return { runFull: true, reason: 'no-ai-reviewer' };
  }
  if (aiReviewAuthors.length === 0) {
    // AI 指名済み・まだレビューが無い。停滞（既定 24h）時だけフォールバック実行するが、
    // 未解決のレビュースレッドまたは未処理の CHANGES_REQUESTED が残っていれば
    // 「指摘解決」を優先して延期する（フォールバックで指摘を無視しない）。
    const stalled =
      input.hoursSinceAiDesignation !== null &&
      input.hoursSinceAiDesignation >= input.stallHoursThreshold;
    const reviewClear =
      input.unresolvedThreadCount === 0 && !input.changesRequestedOutstanding;
    if (stalled && reviewClear) {
      return { runFull: true, reason: 'stall-fallback' };
    }
    return { runFull: false, reason: 'awaiting-ai-review' };
  }
  if (input.unresolvedThreadCount > 0) {
    return { runFull: false, reason: 'unresolved-review-threads' };
  }
  if (input.changesRequestedOutstanding) {
    return { runFull: false, reason: 'changes-requested' };
  }
  return { runFull: true, reason: 'review-resolved' };
}

// ---------------------------------------------------------------------------
// gh CLI ラッパー（Action 外でも GH_TOKEN があれば動作する）
// ---------------------------------------------------------------------------

/** ci.yml のワークフロー名（gh run list の name フィルタと同期）。 */
export const WORKFLOW_NAME = 'CI';
/** ci.yml の gate ジョブ名（jobs.<id>.name と同期）。 */
export const GATE_JOB_NAME = 'CI gate (AI review gate)';
/**
 * ci.yml の skip 検査ジョブ名（jobs.<id>.name と同期・scripts/ci-run-audit.ts 参照）。
 * このジョブは always() で常時実行されるため、ラン分類（classifyRun）からは
 * 除外する。除外しないと「ゲートがスキップしたラン」が full-ran と誤判定され、
 * ポーラーの停滞フォールバック dispatch が止まる。
 */
export const RUN_AUDIT_JOB_NAME = 'CI run audit (skip inspection)';

function gh(args: string[]): string {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function ghJson<T>(args: string[]): T {
  const out = gh(args);
  return JSON.parse(out) as T;
}

export interface PrMeta {
  number: number;
  baseRefName: string;
  headRefName: string;
  headSha: string;
  /** head のソースリポジトリ full_name（fork 判定用）。削除済み fork は null。 */
  headRepoFullName: string | null;
  isDraft: boolean;
  createdAt: string;
}

export interface PrGateData extends PrMeta {
  reviewDecision: string | null;
  requestedReviewerLogins: string[];
  reviewAuthorLogins: string[];
  changedFiles: string[];
  unresolvedThreadCount: number;
  hoursSinceAiDesignation: number | null;
  /**
   * reviewThreads（first:100）の取得が hasNextPage で切り詰められたか。
   * true のとき unresolvedThreadCount は「少なくとも 1 件未解決」の安全側推定。
   */
  reviewThreadsTruncated?: boolean;
}

/** PR のゲート判定に必要なデータを全て収集する。 */
export function fetchPrGateData(
  repo: string,
  prNumber: number,
  aiReviewerLogins: string[],
): PrGateData {
  const meta = ghJson<{
    number: number;
    base: { ref: string };
    head: { ref: string; sha: string; repo: { full_name: string } | null };
    draft: boolean;
    created_at: string;
  }>(['api', `repos/${repo}/pulls/${prNumber}`]);
  const prMeta: PrMeta = {
    number: meta.number,
    baseRefName: meta.base.ref,
    headRefName: meta.head.ref,
    headSha: meta.head.sha,
    headRepoFullName: meta.head.repo?.full_name ?? null,
    isDraft: meta.draft,
    createdAt: meta.created_at,
  };

  const requested = ghJson<{ users: Array<{ login: string }> }>([
    'api',
    `repos/${repo}/pulls/${prNumber}/requested_reviewers`,
  ]);
  const reviews = ghJson<Array<{ user: { login: string } | null }>>([
    'api',
    `repos/${repo}/pulls/${prNumber}/reviews?per_page=100`,
  ]);
  const filesOut = gh([
    'api',
    '--paginate',
    `repos/${repo}/pulls/${prNumber}/files?per_page=100`,
    '--jq',
    '.[].filename',
  ]).trim();
  const changedFiles = filesOut.length > 0 ? filesOut.split('\n') : [];

  // reviewDecision と未解決スレッド数を GraphQL で取得する。reviewThreads は
  // first:100 で切り詰めるため、pageInfo.hasNextPage が true なら 100 件超の未解決数が
  // 不明 → 「少なくとも 1 件未解決」として延期側（安全側）に倒す。
  const gql = ghJson<{
    data: {
      repository: {
        pullRequest: {
          reviewDecision: string | null;
          reviewThreads: {
            nodes: Array<{ isResolved: boolean }>;
            pageInfo: { hasNextPage: boolean };
          } | null;
        } | null;
      };
    };
  }>([
    'api',
    'graphql',
    '-f',
    'query=query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewDecision reviewThreads(first: 100) { nodes { isResolved } pageInfo { hasNextPage } } } } }',
    '-f',
    `owner=${repo.split('/')[0]}`,
    '-f',
    `name=${repo.split('/')[1]}`,
    '-F',
    `number=${prNumber}`,
  ]);
  const prNode = gql.data.repository.pullRequest;
  if (prNode === null) {
    throw new Error(`PR #${prNumber} not found in ${repo}`);
  }
  const reviewThreads = prNode.reviewThreads;
  // reviewThreads が読めない異常系は安全側（未解決あり＝延期）に倒す。
  const unresolvedInPage =
    reviewThreads === null
      ? 1
      : reviewThreads.nodes.filter((n) => !n.isResolved).length;
  const reviewThreadsTruncated =
    reviewThreads !== null && reviewThreads.pageInfo.hasNextPage;
  const unresolvedThreadCount = reviewThreadsTruncated
    ? Math.max(unresolvedInPage, 1) // 切り詰めあり → 過大評価側（延期）
    : unresolvedInPage;
  if (reviewThreadsTruncated) {
    // 切り詰めは判定を「延期側」に倒すだけで正確な件数は不明。ログと
    // workflow annotation で顕在化させ、放置しない（run ログ・Summary に出る）。
    console.log(
      `::warning::PR #${prNumber}: reviewThreads が first:100 で切り詰め（hasNextPage=true）。未解決スレッド数は正確ではなく安全側（延期）に倒しています。`,
    );
  }

  // timeline の review_requested から AI 指名経過時間を計算（失敗しても null 続行）。
  let hoursSinceAiDesignation: number | null = null;
  try {
    const timelineOut = gh([
      'api',
      '--paginate',
      `repos/${repo}/issues/${prNumber}/timeline?per_page=100`,
      '--jq',
      '[.[] | select(.event == "review_requested") | { login: (.requested_reviewer.login // .reviewer.login // empty), at: .created_at }] | .[] | select(.login != null)',
    ]).trim();
    const aiLogins = new Set(aiReviewerLogins);
    const events: Array<{ login: string; at: string }> = [];
    if (timelineOut.length > 0) {
      for (const line of timelineOut.split('\n')) {
        const ev = JSON.parse(line) as { login: string; at: string };
        if (aiLogins.has(ev.login)) events.push(ev);
      }
    }
    if (events.length > 0) {
      const earliest = events
        .map((e) => e.at)
        .sort()
        .filter((at, _i, arr) => arr.indexOf(at) === 0)[0];
      hoursSinceAiDesignation =
        (Date.now() - new Date(earliest).getTime()) / 3600_000;
    }
  } catch {
    hoursSinceAiDesignation = null; // timeline 読み取り不可 → 停滞判定は発火しない
  }

  return {
    ...prMeta,
    reviewDecision: prNode.reviewDecision,
    requestedReviewerLogins: requested.users.map((u) => u.login),
    reviewAuthorLogins: reviews
      .map((r) => r.user?.login)
      .filter((l): l is string => l !== undefined),
    changedFiles,
    unresolvedThreadCount,
    hoursSinceAiDesignation,
    reviewThreadsTruncated,
  };
}

/** PrGateData から純粋関数 decideCiGate への入力を組み立てる。 */
export function toGateInput(
  data: PrGateData,
  opts: {
    isPullRequestEvent: boolean;
    force: boolean;
    aiReviewerLogins: string[];
    stallHours: number;
  },
): CiGateInput {
  return {
    isPullRequestEvent: opts.isPullRequestEvent,
    force: opts.force,
    docsOnly: isDocsOnlyChange(data.changedFiles),
    aiReviewerLogins: opts.aiReviewerLogins,
    requestedReviewerLogins: data.requestedReviewerLogins,
    reviewAuthorLogins: data.reviewAuthorLogins,
    unresolvedThreadCount: data.unresolvedThreadCount,
    changesRequestedOutstanding: data.reviewDecision === 'CHANGES_REQUESTED',
    hoursSinceAiDesignation: data.hoursSinceAiDesignation,
    stallHoursThreshold: opts.stallHours,
  };
}

// ---------------------------------------------------------------------------
// 実行済みランの分類（poll モードの重複防止）
// ---------------------------------------------------------------------------

export type FullCiState =
  /** gate 以外のジョブが完了している（フル CI 実行済み。再実行しない）。 */
  | 'full-ran'
  /** gate のみ、または gate 以降のジョブが全てスキップ（後で再評価してよい）。 */
  | 'gate-skipped'
  /** まだ完了していないジョブがある（実行中）。 */
  | 'running'
  /** gate ジョブ自体が失敗（要人手確認。再 dispatch しない）。 */
  | 'gate-failed';

export interface RunJobInfo {
  name: string;
  status: string;
  conclusion: string | null;
}

export interface RunInfo {
  databaseId: number;
  name: string;
  status: string;
  conclusion: string | null;
}

/** ランのジョブ一覧からフル CI の状態を分類する。 */
export function classifyRun(jobs: RunJobInfo[]): FullCiState {
  if (jobs.length === 0) {
    // ラン直後はジョブがまだ生成されない。gate-skipped と誤分類すると
    // 二重 dispatch を誘発するため running として扱う。
    return 'running';
  }
  const gateJob = jobs.find((j) => j.name === GATE_JOB_NAME);
  if (gateJob !== undefined && gateJob.conclusion === 'failure') {
    return 'gate-failed';
  }
  if (gateJob !== undefined && gateJob.status !== 'completed') {
    // gate ジョブ自体が queued / in_progress の場合、後続ジョブがまだ生成されないことが
    // あり gate-skipped と誤分類すると二重 dispatch を誘発するため running として扱う。
    return 'running';
  }
  // skip 検査ジョブ（RUN_AUDIT_JOB_NAME）は常に実行される付随ジョブなので、
  // フル CI の実行有無の判定に含めない（含めるとスキップ時 full-ran 誤判定になる）。
  const others = jobs.filter(
    (j) => j.name !== GATE_JOB_NAME && j.name !== RUN_AUDIT_JOB_NAME,
  );
  if (others.some((j) => j.status !== 'completed')) {
    return 'running';
  }
  if (others.some((j) => j.conclusion === 'success' || j.conclusion === 'failure')) {
    return 'full-ran';
  }
  return 'gate-skipped';
}

/** 指定 SHA の CI ワークフローラン一覧（新しい順）。 */
export function listCiRunsForSha(repo: string, sha: string): RunInfo[] {
  const runs = ghJson<RunInfo[]>([
    'run',
    'list',
    '--repo',
    repo,
    '--commit',
    sha,
    '--limit',
    '50',
    '--json',
    'databaseId,name,status,conclusion',
  ]);
  return runs.filter((r) => r.name === WORKFLOW_NAME);
}

/** ラン内のジョブ状態。 */
export function getRunJobs(repo: string, runId: number): RunJobInfo[] {
  const out = ghJson<{ jobs: RunJobInfo[] }>([
    'api',
    `repos/${repo}/actions/runs/${runId}/jobs?per_page=100`,
  ]);
  return out.jobs;
}

/** 指定 SHA でフル CI が既に走ったか（dispatch 判断用）。 */
export function shouldDispatchForSha(repo: string, sha: string): {
  dispatch: boolean;
  reason: string;
} {
  const runs = listCiRunsForSha(repo, sha);
  if (runs.length === 0) {
    return { dispatch: true, reason: 'no-ci-run-for-sha' };
  }
  let sawRunning = false;
  let sawFull = false;
  for (const run of runs) {
    const state = classifyRun(getRunJobs(repo, run.databaseId));
    if (state === 'gate-failed') {
      return { dispatch: false, reason: `gate-failed(run ${run.databaseId})` };
    }
    if (state === 'running') sawRunning = true;
    if (state === 'full-ran') sawFull = true;
  }
  if (sawRunning) return { dispatch: false, reason: 'run-in-progress' };
  if (sawFull) return { dispatch: false, reason: 'full-ci-already-ran' };
  return { dispatch: true, reason: 'gate-skipped-only' };
}

// ---------------------------------------------------------------------------
// CLI（check / poll モード）
// ---------------------------------------------------------------------------

interface CliOptions {
  mode: 'check' | 'poll';
  pr?: number;
  repo: string;
  force: boolean;
  dryRun: boolean;
  stallHours: number;
  /** --stall-hours が指定されたか（設定の出所表示に使う）。 */
  stallHoursFromCli: boolean;
}

function detectRepo(): string {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], {
      encoding: 'utf8',
    }).trim();
    const m = /(?:github\.com[/:])([^/]+\/[^/.]+?)(?:\.git)?$/.exec(url);
    if (m) return m[1];
  } catch {
    // git remote 不明 → 呼び出し側で --repo 必須エラーになる
  }
  throw new Error(
    'リポジトリを解決できません。--repo owner/name か GITHUB_REPOSITORY を指定してください。',
  );
}

function parseArgs(argv: string[]): CliOptions {
  const mode = argv[0];
  if (mode !== 'check' && mode !== 'poll') {
    throw new Error(`mode は check か poll: ${mode ?? '(未指定)'}`);
  }
  const opts: CliOptions = {
    mode,
    repo: '',
    force: false,
    dryRun: false,
    stallHours: Number(process.env.CI_GATE_STALL_HOURS ?? '') || DEFAULT_STALL_HOURS,
    stallHoursFromCli: false,
  };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--pr') opts.pr = Number(argv[++i]);
    else if (a === '--repo') opts.repo = argv[++i];
    else if (a === '--force') opts.force = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--stall-hours') {
      opts.stallHours = Number(argv[++i]);
      opts.stallHoursFromCli = true;
    }
    else throw new Error(`不明な引数: ${a}`);
  }
  if (!opts.repo) opts.repo = detectRepo();
  if (mode === 'check' && (opts.pr === undefined || !Number.isFinite(opts.pr))) {
    throw new Error('check モードには --pr <number> が必要です。');
  }
  if (!Number.isFinite(opts.stallHours) || opts.stallHours <= 0) {
    throw new Error(`--stall-hours は正の数: ${argv}`);
  }
  return opts;
}

function appendOutput(lines: string[]): void {
  const target = process.env.GITHUB_OUTPUT;
  if (target) appendFileSync(target, lines.join('\n') + '\n');
}

function appendSummary(markdown: string): void {
  const target = process.env.GITHUB_STEP_SUMMARY;
  if (target) appendFileSync(target, markdown + '\n');
}

const REASON_LABELS: Record<CiGateReason, string> = {
  'non-pr-event': 'PR 以外イベント（schedule / dispatch）',
  forced: 'force 指定（手動フル実行）',
  'docs-only': 'docs のみ変更（CI スキップ）',
  'no-ai-reviewer': 'AI レビュワー未指名（即時実行）',
  'stall-fallback': `AI レビュー停滞（しきい値超過）フォールバック`,
  'awaiting-ai-review': 'AI レビュワーのレビュー待ち（延期）',
  'unresolved-review-threads': '未解決のレビュースレッドあり（延期）',
  'changes-requested': 'CHANGES_REQUESTED 未処理（延期）',
  'review-resolved': 'レビュー指摘解決済み（実行）',
  // ワークフロー側フォールバックが出力する理由値（decideCiGate は返さない）。
  'bootstrap-script-absent':
    'デフォルトブランチに判定スクリプトなし（ワークフローのフォールバックでフル実行）',
};

/** check モード: PR 1 件の判定を出力する（ワークフローの gate ジョブ用）。 */
function runCheck(opts: CliOptions): void {
  const config = resolveCiGateConfig(
    process.env.AI_REVIEWER_LOGINS,
    process.env.CI_GATE_STALL_HOURS,
    opts.stallHoursFromCli,
  );
  const aiReviewerLogins = config.aiReviewerLogins;
  const data = fetchPrGateData(opts.repo, opts.pr as number, aiReviewerLogins);
  const input = toGateInput(data, {
    isPullRequestEvent: true, // gate ジョブは pull_request / dispatch(PR番号) のみで呼ぶ
    force: opts.force,
    aiReviewerLogins,
    stallHours: opts.stallHours,
  });
  const decision = decideCiGate(input);
  appendOutput([
    `run_full_ci=${decision.runFull ? 'true' : 'false'}`,
    `gate_reason=${decision.reason}`,
  ]);
  appendSummary(
    `## CI ゲート判定: PR #${data.number}\n\n` +
      `- フル CI: **${decision.runFull ? '実行' : 'スキップ'}**\n` +
      `- 理由: \`${decision.reason}\` — ${REASON_LABELS[decision.reason]}\n` +
      `- AI レビュワー指名: ${data.requestedReviewerLogins.length > 0 ? 'あり' : 'なし'} / ` +
      `レビュー済み: ${data.reviewAuthorLogins.length > 0 ? 'あり' : 'なし'} / ` +
      `未解決スレッド: ${data.unresolvedThreadCount}\n` +
      `- 設定（実効値と出所）: \`${formatCiGateConfig(config, opts.stallHours)}\``,
  );
  console.log(
    `[ci-gate] PR #${data.number}: run_full_ci=${decision.runFull} reason=${decision.reason} ${formatCiGateConfig(config, opts.stallHours)}`,
  );
}

const STALL_COMMENT_MARKER = '<!-- ci-gate:stall-fallback -->';

function hasStallComment(repo: string, pr: number): boolean {
  try {
    const out = gh([
      'api',
      '--paginate',
      `repos/${repo}/issues/${pr}/comments?per_page=100`,
      '--jq',
      '[.[].body] | join("\\n")',
    ]);
    return out.includes(STALL_COMMENT_MARKER);
  } catch {
    return false; // 投稿確認できない場合は再投稿側（重複は許容）に倒す
  }
}

function postStallComment(repo: string, pr: number, stallHours: number): void {
  const body =
    `${STALL_COMMENT_MARKER}\n` +
    `⏱️ AI レビュワーのレビューが ${stallHours} 時間以上待っているため、` +
    `フォールバックとして CI を実行します（AI レビュー結果が出た場合はその指摘に従って再実行してください）。`;
  gh(['pr', 'comment', String(pr), '--repo', repo, '--body', body]);
}

/** poll モード: open PR を順に評価し、解決済みなら ci.yml を dispatch する。 */
function runPoll(opts: CliOptions): void {
  const config = resolveCiGateConfig(
    process.env.AI_REVIEWER_LOGINS,
    process.env.CI_GATE_STALL_HOURS,
    opts.stallHoursFromCli,
  );
  // 実効値と出所を先頭に 1 行出力する（gate ジョブとの対称性を保ち、運用者が
  // リポジトリ変数が反映されたかをログから確認できるようにする）。
  console.log(`[ci-gate] poll 設定: ${formatCiGateConfig(config, opts.stallHours)}`);
  const aiReviewerLogins = config.aiReviewerLogins;
  // --paginate で全ページを継続取得し、1 行 = 1 PR の JSON として受け取る
  // （100 件到達時の切り捨てを防ぐ）。
  const listOut = gh([
    'api',
    '--paginate',
    `repos/${opts.repo}/pulls?state=open&per_page=100`,
    '--jq',
    '.[] | { number, baseRefName: .base.ref, headRefName: .head.ref, headSha: .head.sha, headRepoFullName: (.head.repo.full_name // null), isDraft: .draft, createdAt: .created_at } | @json',
  ]);
  const prs = parseOpenPrList(listOut);
  let dispatched = 0;
  let deferred = 0;
  let skipped = 0;
  let errors = 0;
  for (const pr of prs) {
    const skip = pollSkipReason(pr, opts.repo);
    if (skip !== null) {
      const detail = skip === 'fork' ? ` (${pr.headRepoFullName})` : '';
      console.log(
        `[ci-gate] PR #${pr.number}: ${POLL_SKIP_LABELS[skip]}${detail} → skip`,
      );
      skipped++;
      continue;
    }
    try {
      const data = fetchPrGateData(opts.repo, pr.number, aiReviewerLogins);
      if (touchesGateSensitiveFiles(data.changedFiles)) {
        // 変更集合にゲート／ワークフロー定義を含む PR は、dispatch が head 側定義で
        // 実行されるため自動 dispatch してもゲートを信用できない → 手動
        // workflow_dispatch（必要なら force=true）を要求する。
        console.log(
          `[ci-gate] PR #${pr.number}: ゲート／ワークフロー定義ファイルを変更 → skip（自動 dispatch 対象外。手動 workflow_dispatch を使用）`,
        );
        skipped++;
        continue;
      }
      const input = toGateInput(data, {
        isPullRequestEvent: true,
        force: false,
        aiReviewerLogins,
        stallHours: opts.stallHours,
      });
      const decision = decideCiGate(input);
      if (!decision.runFull) {
        console.log(
          `[ci-gate] PR #${pr.number}: defer（${decision.reason} — ${REASON_LABELS[decision.reason]}）`,
        );
        deferred++;
        continue;
      }
      const gate = shouldDispatchForSha(opts.repo, pr.headSha);
      if (!gate.dispatch) {
        console.log(
          `[ci-gate] PR #${pr.number}: dispatch 不要（${gate.reason}）reason=${decision.reason}`,
        );
        continue;
      }
      if (opts.dryRun) {
        // dry-run は書き込み操作（コメント投稿・dispatch）を一切行わず、予定のみ出力する。
        if (decision.reason === 'stall-fallback') {
          console.log(
            `[ci-gate] PR #${pr.number}: [dry-run] stall 通知コメントの投稿を予定`,
          );
        }
        console.log(
          `[ci-gate] PR #${pr.number}: [dry-run] dispatch 予定: ${pr.headRefName} @ ${pr.headSha}（${decision.reason}）`,
        );
      } else {
        if (
          decision.reason === 'stall-fallback' &&
          !hasStallComment(opts.repo, pr.number)
        ) {
          try {
            postStallComment(opts.repo, pr.number, opts.stallHours);
          } catch (err) {
            // コメント投稿の失敗で dispatch 本体を止めない（フォールバック CI が主眼）。
            console.warn(
              `[ci-gate] PR #${pr.number}: stall 通知コメントの投稿に失敗（dispatch は続行）:`,
              err,
            );
          }
        }
        // dispatch 時に PR 番号を渡すと ci.yml 側でもう一度判定される（多層防御）。
        gh([
          'workflow',
          'run',
          'ci.yml',
          '--repo',
          opts.repo,
          '--ref',
          pr.headRefName,
          '-f',
          `pr_number=${pr.number}`,
        ]);
        console.log(
          `[ci-gate] PR #${pr.number}: ci.yml を dispatch（${decision.reason}）ref=${pr.headRefName}`,
        );
      }
      dispatched++;
    } catch (err) {
      console.error(`[ci-gate] PR #${pr.number}: 処理エラー（続行）:`, err);
      errors++;
    }
  }
  console.log(
    `[ci-gate] poll 完了: dispatch=${dispatched} defer=${deferred} skip=${skipped} errors=${errors} total=${prs.length}`,
  );
  if (errors > 0) {
    // 構造的失敗（トークン権限変更・API 仕様変更など）はスケジュール実行の失敗として
    // 顕在化させ、放置しない。個別 PR の失敗続行方針は維持する。
    appendSummary(
      `## CI レビューゲートポーラー\n\n⚠️ ${errors} 件の PR で処理エラーが発生しました（詳細は run ログ）。視認性のためスケジュール実行を失敗として扱います。`,
    );
    process.exitCode = 1;
  }
}

// 直接実行された場合のみ CLI を動かす（vitest から import しても副作用なし）。
const invokedDirectly =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (invokedDirectly) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.mode === 'check') runCheck(opts);
    else runPoll(opts);
  } catch (err) {
    console.error('[ci-gate] 失敗:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
}