// CI ラン監査（skip 検査）— Issue #157 §4。
// 朝間バッチ T1 PR-A（#153 実測）: 人間レビュワー（tinaba）のみ指名・AI 未指名。
//
// 背景:
// ci.yml の verify / image-build ジョブは、gate ジョブが「フル CI 不要」と判定すると
// スキップされる。GitHub Actions は skipped ジョブを required status check として
// 通過させ得るため、「ランの結論が success」は「検証が走った」を意味しない
// （実測: run 50347961667（PR #167）と run 50352138935（PR #169）で verify /
// image-build が skipping のままラン結論が success）。
//
// このスクリプトは対象ランの必須ジョブ一覧を照合し、次を検出したら失敗する。
// - skipped（ゲート延期・docs のみ変更によるスキップ）
// - cancelled
// - ランにジョブが存在しない（未実行）
// - completed 以外の status、success 以外の conclusion
// 「意図的なスキップを許容する」指定（--allow-skipped）がある場合のみ skipped を
// 合格に倒し、許容した旨をログとジョブサマリーへ残す。cancelled / 未実行 / 失敗は
// 許容しない。既定は失敗（安全側）。
//
// 使い方:
//   node --import tsx scripts/ci-run-audit.ts audit --run-id <id> [--repo owner/name]
//        [--allow-skipped] [--allow-skip-reason <text>]
//
// 環境変数:
//   GITHUB_REPOSITORY  既定リポジトリ（owner/name）
//   GITHUB_RUN_ID      既定の監査対象ラン ID
//   GH_TOKEN           gh CLI 認証（Actions では github.token）
//
// 注意: ci.yml のジョブ名は REQUIRED_JOB_NAMES（必須ジョブ）と ci-gate.ts の
// RUN_AUDIT_JOB_NAME（この監査ジョブ自身）と同期させること。単体テストで
// ドリフトを検出する。判定はワークフロー定義を含まない API 照合のみで完結する
// （シークレットも Azure 資格情報も渡さない）。

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------------------
// 純粋ロジック（単体テスト対象: scripts/ci-run-audit.test.ts）
// ---------------------------------------------------------------------------

/**
 * フル CI が「走った」ことを示す必須ジョブ名（ci.yml の jobs.<id>.name と同期）。
 * ここに挙げないジョブをスキップしても監査は合格する（＝必須ジョブの定義変更は
 * ci.yml と本定数を同時に変更する）。
 */
export const REQUIRED_JOB_NAMES: readonly string[] = [
  'typecheck / unit / integration / build / e2e (Chromium)',
  'Docker image build (Dockerfile)',
];

export interface AuditJobInfo {
  name: string;
  status: string;
  conclusion: string | null;
}

export type AuditFindingKind =
  | 'missing'
  | 'incomplete'
  | 'skipped'
  | 'cancelled'
  | 'failed';

export interface AuditFinding {
  job: string;
  kind: AuditFindingKind;
  status: string;
  conclusion: string | null;
}

export interface AuditDecision {
  /** 必須ジョブがすべて success（許容されたスキップを除く）。 */
  ok: boolean;
  /** success だった必須ジョブ名。 */
  passed: string[];
  /** 全指摘（--allow-skipped 許容分を含む）。 */
  findings: AuditFinding[];
  /** --allow-skipped により合格へ倒した skipped 指摘（ログ・サマリーへ記録する）。 */
  allowedSkips: AuditFinding[];
}

export interface AuditOptions {
  /** skipped を合格として許容するか（既定 false）。 */
  allowSkipped: boolean;
}

export const AUDIT_FINDING_LABELS: Record<AuditFindingKind, string> = {
  missing: 'ランにジョブが存在しない（未実行）',
  incomplete: 'ジョブが完了していない',
  skipped: 'スキップされた',
  cancelled: 'キャンセルされた',
  failed: '失敗した',
};

/** ランのジョブ一覧から必須ジョブの充足を判定する。 */
export function auditRunJobs(
  jobs: AuditJobInfo[],
  options: AuditOptions,
): AuditDecision {
  const findings: AuditFinding[] = [];
  const passed: string[] = [];
  for (const job of REQUIRED_JOB_NAMES) {
    const found = jobs.find((j) => j.name === job);
    if (found === undefined) {
      findings.push({ job, kind: 'missing', status: 'not-found', conclusion: null });
      continue;
    }
    if (found.status !== 'completed') {
      findings.push({
        job,
        kind: 'incomplete',
        status: found.status,
        conclusion: found.conclusion,
      });
      continue;
    }
    if (found.conclusion === 'success') {
      passed.push(job);
      continue;
    }
    // conclusion が null（未完の報告）も success ではないため failed として扱う。
    const kind: AuditFindingKind =
      found.conclusion === 'skipped'
        ? 'skipped'
        : found.conclusion === 'cancelled'
          ? 'cancelled'
          : 'failed';
    findings.push({ job, kind, status: found.status, conclusion: found.conclusion });
  }
  if (!options.allowSkipped) {
    return { ok: findings.length === 0, passed, findings, allowedSkips: [] };
  }
  // 許容するのは「スキップ」のみ。キャンセル・未実行・失敗は要求の趣旨
  // （意図的にスキップした場合の例外）に該当しないため不合格のまま残す。
  const allowedSkips = findings.filter((f) => f.kind === 'skipped');
  const blocking = findings.filter((f) => f.kind !== 'skipped');
  return { ok: blocking.length === 0, passed, findings, allowedSkips };
}

export interface AuditSummaryInput {
  runId: number;
  event: string | null;
  headSha: string | null;
  jobs: AuditJobInfo[];
  decision: AuditDecision;
  allowSkipReason: string;
}

function verdictLabel(
  job: string,
  decision: AuditDecision,
): { verdict: string; failed: boolean } {
  const finding = decision.findings.find((f) => f.job === job);
  if (finding === undefined) return { verdict: 'success（合格）', failed: false };
  const label = AUDIT_FINDING_LABELS[finding.kind];
  if (
    finding.kind === 'skipped' &&
    decision.allowedSkips.some((f) => f.job === job)
  ) {
    return { verdict: `${label}（許容: 意図的スキップ指定）`, failed: false };
  }
  return { verdict: `${label}（不合格）`, failed: true };
}

/** ジョブサマリー用の Markdown を組み立てる。 */
export function formatAuditSummary(input: AuditSummaryInput): string {
  const { decision } = input;
  const rows = REQUIRED_JOB_NAMES.map((job) => {
    const found = input.jobs.find((j) => j.name === job);
    const { verdict } = verdictLabel(job, decision);
    const status = found?.status ?? 'not-found';
    const conclusion = found?.conclusion ?? '—';
    return `| \`${job}\` | ${status} | ${conclusion} | ${verdict} |`;
  });
  const head = decision.ok
    ? `**合格**（必須ジョブ ${REQUIRED_JOB_NAMES.length} 件中 ${decision.passed.length} 件が success）`
    : `**不合格**（必須ジョブ ${decision.passed.length} 件が success。検出: ${decision.findings
        .filter((f) => !decision.allowedSkips.some((a) => a.job === f.job))
        .map((f) => `\`${f.job}\` — ${AUDIT_FINDING_LABELS[f.kind]}`)
        .join('、')})`;
  const lines = [
    '## CI ラン監査（skip 検査）',
    '',
    `- 対象ラン: ${input.runId}（${input.event ?? '不明'}）`,
    `- head: ${input.headSha ? `\`${input.headSha.slice(0, 7)}\`` : '不明'}`,
    `- 判定: ${head}`,
    `- 意図的スキップの許容: ${input.decision.allowedSkips.length > 0 ? 'あり' : 'なし'}${
      input.allowSkipReason.length > 0 ? `（理由: ${input.allowSkipReason}）` : ''
    }`,
    '',
    '| 必須ジョブ | status | conclusion | 判定 |',
    '|---|---|---|---|',
    ...rows,
    '',
    '「スキップされた」は CI green ではない（skipped ジョブは required check を通過し得るため）。',
  ];
  return lines.join('\n');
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

interface RunMeta {
  event: string | null;
  headSha: string | null;
}

/** ランメタデータ（サマリーの見出し用。取得できなくても監査は続行する）。 */
function fetchRunMeta(repo: string, runId: number): RunMeta {
  try {
    const meta = ghJson<{ event?: string; head_sha?: string }>([
      'api',
      `repos/${repo}/actions/runs/${runId}`,
    ]);
    return { event: meta.event ?? null, headSha: meta.head_sha ?? null };
  } catch {
    return { event: null, headSha: null };
  }
}

/** ジョブ一覧取得の 1 ページサイズとページ数上限ガード（API 異常時の無限ループ防止）。 */
export const JOBS_PAGE_SIZE = 100;
export const MAX_JOBS_PAGES = 20;

/**
 * ラン内のジョブ一覧を全ページ取得する（ Jobs が 100 を超える実行での
 * 取りこぼし防止）。上限ガード超過は安全側に失敗する（黙って打ち切らない）。
 */
export function collectRunJobs(
  fetchPage: (page: number) => { jobs?: AuditJobInfo[] },
  maxPages: number = MAX_JOBS_PAGES,
): AuditJobInfo[] {
  const all: AuditJobInfo[] = [];
  for (let page = 1; ; page++) {
    if (page > maxPages) {
      throw new Error(
        `ジョブ一覧の取得でページ数ガード（${maxPages} ページ）に達したため安全側に失敗します（API 応答が異常の可能性）。`,
      );
    }
    const jobs = fetchPage(page).jobs ?? [];
    all.push(...jobs);
    // 満杯でないページ（= 最終ページまたは空ページ）で終了する。
    if (jobs.length < JOBS_PAGE_SIZE) return all;
  }
}

/** ラン内のジョブ状態。再実行済みジョブは最新の実行のみ取る（filter=latest）。 */
function fetchRunJobs(repo: string, runId: number): AuditJobInfo[] {
  return collectRunJobs((page) =>
    ghJson<{ jobs: AuditJobInfo[] }>([
      'api',
      `repos/${repo}/actions/runs/${runId}/jobs?per_page=${JOBS_PAGE_SIZE}&page=${page}&filter=latest`,
    ]),
  );
}

// ---------------------------------------------------------------------------
// CLI（audit モード）
// ---------------------------------------------------------------------------

export interface AuditCliOptions {
  mode: 'audit';
  runId: number;
  repo: string;
  allowSkipped: boolean;
  allowSkipReason: string;
}

export type AuditEnv = Record<string, string | undefined>;

export function parseAuditArgs(argv: string[], env: AuditEnv = {}): AuditCliOptions {
  const mode = argv[0];
  if (mode !== 'audit') {
    throw new Error(`mode は audit: ${mode ?? '(未指定)'}`);
  }
  const opts: AuditCliOptions = {
    mode,
    runId: Number(env.GITHUB_RUN_ID ?? '') || 0,
    repo: env.GITHUB_REPOSITORY ?? '',
    allowSkipped: false,
    allowSkipReason: '',
  };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--run-id') opts.runId = Number(argv[++i]);
    else if (a === '--repo') opts.repo = argv[++i];
    else if (a === '--allow-skipped') opts.allowSkipped = true;
    else if (a === '--allow-skip-reason') opts.allowSkipReason = argv[++i] ?? '';
    else throw new Error(`不明な引数: ${a}`);
  }
  if (!Number.isFinite(opts.runId) || opts.runId <= 0) {
    throw new Error('audit モードには --run-id <number>（または GITHUB_RUN_ID）が必要です。');
  }
  if (!opts.repo) {
    throw new Error(
      'リポジトリを解決できません。--repo owner/name か GITHUB_REPOSITORY を指定してください。',
    );
  }
  if (opts.allowSkipReason.length > 0 && !opts.allowSkipped) {
    // 理由の指定だけ取りこぼすと「許容した」記録が残らないため誤設定として扱う。
    throw new Error('--allow-skip-reason は --allow-skipped と併せて指定してください。');
  }
  return opts;
}

function appendSummary(markdown: string): void {
  const target = process.env.GITHUB_STEP_SUMMARY;
  if (target) appendFileSync(target, markdown + '\n');
}

function runAudit(opts: AuditCliOptions): void {
  const jobs = fetchRunJobs(opts.repo, opts.runId);
  const meta = fetchRunMeta(opts.repo, opts.runId);
  const decision = auditRunJobs(jobs, { allowSkipped: opts.allowSkipped });
  console.log(
    `[ci-audit] run ${opts.runId}: 必須ジョブ ${REQUIRED_JOB_NAMES.length} 件を照合（allow-skipped=${opts.allowSkipped}）`,
  );
  for (const job of REQUIRED_JOB_NAMES) {
    const found = jobs.find((j) => j.name === job);
    const { verdict, failed } = verdictLabel(job, decision);
    const status = found?.status ?? 'not-found';
    const conclusion = found?.conclusion ?? 'null';
    console.log(
      `[ci-audit] ${job}: status=${status} conclusion=${conclusion} → ${verdict}`,
    );
    const finding = decision.findings.find((f) => f.job === job);
    const tolerated = decision.allowedSkips.some((f) => f.job === job);
    if (tolerated) {
      // --allow-skipped により合格へ倒した場合のみ warning（失敗扱いにしない）。
      console.log(
        `::warning::title=意図的スキップを許容::${job} が ${conclusion}（理由: ${
          opts.allowSkipReason.length > 0 ? opts.allowSkipReason : '未指定'
        }）`,
      );
      continue;
    }
    if (!failed) continue;
    console.log(
      `::error::title=必須ジョブが未充足::${job} — ${AUDIT_FINDING_LABELS[
        finding?.kind ?? 'missing'
      ]}（status=${status} conclusion=${conclusion}）`,
    );
  }
  appendSummary(
    formatAuditSummary({
      runId: opts.runId,
      event: meta.event,
      headSha: meta.headSha,
      jobs,
      decision,
      allowSkipReason: opts.allowSkipReason,
    }),
  );
  if (!decision.ok) {
    console.log(
      `[ci-audit] run ${opts.runId}: 不合格（必須ジョブの skip・未実行・失敗を検出）`,
    );
    process.exitCode = 1;
  } else {
    console.log(`[ci-audit] run ${opts.runId}: 合格`);
  }
}

// 直接実行された場合のみ CLI を動かす（vitest から import しても副作用なし）。
const invokedDirectly =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (invokedDirectly) {
  try {
    runAudit(parseAuditArgs(process.argv.slice(2)));
  } catch (err) {
    console.error(
      '[ci-audit] 失敗:',
      err instanceof Error ? err.message : err,
    );
    process.exitCode = 1;
  }
}