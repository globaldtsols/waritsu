// scripts/ci-run-audit.ts の単体テスト（Issue #157 §4・skip 穴の封じ込め）。
// 「ラン結論 success」が「必須ジョブが走った」を意味しない事実に対する監査の判定表を固定する。

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  AUDIT_FINDING_LABELS,
  JOBS_PAGE_SIZE,
  MAX_JOBS_PAGES,
  REQUIRED_JOB_NAMES,
  auditRunJobs,
  collectRunJobs,
  formatAuditSummary,
  parseAuditArgs,
  type AuditJobInfo,
} from './ci-run-audit';

const VERIFY = 'typecheck / unit / integration / build / e2e (Chromium)';
const IMAGE = 'Docker image build (Dockerfile)';

function completed(name: string, conclusion: string | null): AuditJobInfo {
  return { name, status: 'completed', conclusion };
}

describe('auditRunJobs', () => {
  it('必須ジョブが全て success なら合格', () => {
    const decision = auditRunJobs(
      [
        { name: 'CI gate (AI review gate)', status: 'completed', conclusion: 'success' },
        completed(VERIFY, 'success'),
        completed(IMAGE, 'success'),
      ],
      { allowSkipped: false },
    );
    expect(decision.ok).toBe(true);
    expect(decision.findings).toEqual([]);
    expect(decision.passed).toEqual([...REQUIRED_JOB_NAMES]);
  });

  it('docs のみ変更で両ジョブが skipped なら不合格（skip された＝green ではない）', () => {
    const decision = auditRunJobs(
      [completed(VERIFY, 'skipped'), completed(IMAGE, 'skipped')],
      { allowSkipped: false },
    );
    expect(decision.ok).toBe(false);
    expect(decision.passed).toEqual([]);
    expect(decision.findings.map((f) => f.kind)).toEqual(['skipped', 'skipped']);
    expect(decision.allowedSkips).toEqual([]);
  });

  it('片方が success で片方が skipped なら不合格', () => {
    const decision = auditRunJobs(
      [completed(VERIFY, 'success'), completed(IMAGE, 'skipped')],
      { allowSkipped: false },
    );
    expect(decision.ok).toBe(false);
    expect(decision.passed).toEqual([VERIFY]);
    expect(decision.findings).toEqual([
      { job: IMAGE, kind: 'skipped', status: 'completed', conclusion: 'skipped' },
    ]);
  });

  it('ランにジョブがなければ不合格（未実行）', () => {
    const decision = auditRunJobs([], { allowSkipped: false });
    expect(decision.ok).toBe(false);
    expect(decision.findings.map((f) => f.kind)).toEqual(['missing', 'missing']);
  });

  it('完了していないジョブは incomplete として不合格', () => {
    const decision = auditRunJobs(
      [
        { name: VERIFY, status: 'in_progress', conclusion: null },
        completed(IMAGE, 'success'),
      ],
      { allowSkipped: false },
    );
    expect(decision.ok).toBe(false);
    expect(decision.findings).toEqual([
      { job: VERIFY, kind: 'incomplete', status: 'in_progress', conclusion: null },
    ]);
  });

  it('失敗・キャンセル・conclusion null は skipped 扱いにせず不合格', () => {
    expect(
      auditRunJobs(
        [completed(VERIFY, 'failure'), completed(IMAGE, 'success')],
        { allowSkipped: false },
      ).findings[0]?.kind,
    ).toBe('failed');
    expect(
      auditRunJobs(
        [completed(VERIFY, 'cancelled'), completed(IMAGE, 'success')],
        { allowSkipped: false },
      ).findings[0]?.kind,
    ).toBe('cancelled');
    expect(
      auditRunJobs(
        [completed(VERIFY, null), completed(IMAGE, 'success')],
        { allowSkipped: false },
      ).findings[0]?.kind,
    ).toBe('failed');
  });

  it('--allow-skipped 指定時のみ skipped を合格に倒し、記録を残す', () => {
    const decision = auditRunJobs(
      [completed(VERIFY, 'skipped'), completed(IMAGE, 'skipped')],
      { allowSkipped: true },
    );
    expect(decision.ok).toBe(true);
    expect(decision.allowedSkips.map((f) => f.job)).toEqual([...REQUIRED_JOB_NAMES]);
    expect(decision.passed).toEqual([]);
    expect(decision.findings.length).toBe(2);
  });

  it('--allow-skipped は cancelled・未実行・失敗を許容しない', () => {
    const decision = auditRunJobs(
      [{ name: VERIFY, status: 'completed', conclusion: 'cancelled' }],
      { allowSkipped: true },
    );
    expect(decision.ok).toBe(false);
    expect(decision.allowedSkips).toEqual([]);
  });

  it('指摘のラベルが全種用意されている（サマリー出力の空欄を防ぐ）', () => {
    for (const kind of [
      'missing',
      'incomplete',
      'skipped',
      'cancelled',
      'failed',
    ] as const) {
      expect(AUDIT_FINDING_LABELS[kind].length).toBeGreaterThan(0);
    }
  });
});

describe('collectRunJobs（全ページ取得）', () => {
  function fullPage(count: number, offset = 0): AuditJobInfo[] {
    return Array.from({ length: count }, (_, i) =>
      completed(`job-${offset + i}`, 'success'),
    );
  }

  it('100 job を超える複数ページをすべて取得する', () => {
    const pages = [fullPage(JOBS_PAGE_SIZE), fullPage(JOBS_PAGE_SIZE, 100), fullPage(5, 200)];
    const fetched: number[] = [];
    const jobs = collectRunJobs((page) => {
      fetched.push(page);
      return { jobs: pages[page - 1] ?? [] };
    });
    expect(jobs.length).toBe(205);
    expect(fetched).toEqual([1, 2, 3]);
    expect(jobs[204]?.name).toBe('job-204');
  });

  it('1 ページに収まる場合は次のページを取得しない', () => {
    let calls = 0;
    const jobs = collectRunJobs(() => {
      calls += 1;
      return { jobs: fullPage(3) };
    });
    expect(calls).toBe(1);
    expect(jobs.length).toBe(3);
  });

  it('空ページは取得終了として扱う', () => {
    let calls = 0;
    const jobs = collectRunJobs((page) => {
      calls += 1;
      return page === 1 ? { jobs: fullPage(JOBS_PAGE_SIZE) } : { jobs: [] };
    });
    expect(calls).toBe(2);
    expect(jobs.length).toBe(JOBS_PAGE_SIZE);
  });

  it('jobs フィールド欠落は空ページとして扱う', () => {
    const jobs = collectRunJobs(() => ({}));
    expect(jobs).toEqual([]);
  });

  it('API エラーは伝播する（黙って部分結果で合格にしない）', () => {
    expect(() =>
      collectRunJobs(() => {
        throw new Error('API 500');
      }),
    ).toThrow(/API 500/);
  });

  it('ページ数ガード超過は安全側に失敗する（無限ループ・黙って打ち切り防止）', () => {
    let calls = 0;
    expect(() =>
      collectRunJobs(
        () => {
          calls += 1;
          return { jobs: fullPage(JOBS_PAGE_SIZE) };
        },
        3,
      ),
    ).toThrow(/ページ数ガード/);
    expect(calls).toBe(3);
    expect(MAX_JOBS_PAGES).toBeGreaterThan(1);
  });
});

describe('parseAuditArgs', () => {
  it('run-id・repo・許容指定を読み取る', () => {
    const opts = parseAuditArgs(
      ['audit', '--run-id', '50347961667', '--repo', 'globaldtsols/waritsu', '--allow-skipped', '--allow-skip-reason', 'docs のみ'],
      { GITHUB_REPOSITORY: 'owner/repo' },
    );
    expect(opts.runId).toBe(50347961667);
    expect(opts.repo).toBe('globaldtsols/waritsu');
    expect(opts.allowSkipped).toBe(true);
    expect(opts.allowSkipReason).toBe('docs のみ');
  });

  it('GITHUB_RUN_ID・GITHUB_REPOSITORY を既定値に使う', () => {
    const opts = parseAuditArgs(['audit'], {
      GITHUB_RUN_ID: '123',
      GITHUB_REPOSITORY: 'owner/repo',
    });
    expect(opts.runId).toBe(123);
    expect(opts.repo).toBe('owner/repo');
    expect(opts.allowSkipped).toBe(false);
  });

  it('run-id 未指定・repo 未解決はエラー（安全側に黙らない）', () => {
    expect(() => parseAuditArgs(['audit'], {})).toThrow(/--run-id/);
    expect(() => parseAuditArgs(['audit', '--run-id', '1'], {})).toThrow(/リポジトリ/);
  });

  it('mode が audit 以外・不明な引数はエラー', () => {
    expect(() => parseAuditArgs(['check'], {})).toThrow(/mode/);
    expect(() =>
      parseAuditArgs(['audit', '--run-id', '1', '--bogus'], {
        GITHUB_REPOSITORY: 'owner/repo',
      }),
    ).toThrow(/不明な引数/);
  });

  it('理由だけ指定して --allow-skipped を忘れたらエラー（許容記録の欠落を防ぐ）', () => {
    expect(() =>
      parseAuditArgs(
        ['audit', '--run-id', '1', '--allow-skip-reason', 'docs のみ'],
        { GITHUB_REPOSITORY: 'owner/repo' },
      ),
    ).toThrow(/--allow-skipped/);
  });
});

describe('formatAuditSummary', () => {
  const jobs: AuditJobInfo[] = [completed(VERIFY, 'skipped'), completed(IMAGE, 'success')];

  it('不合格時は検出した理由とジョブ別判定を表す', () => {
    const decision = auditRunJobs(jobs, { allowSkipped: false });
    const md = formatAuditSummary({
      runId: 50347961667,
      event: 'pull_request',
      headSha: 'db32197eb838165e08ba48c4091cdec3567a0d3f',
      jobs,
      decision,
      allowSkipReason: '',
    });
    expect(md).toContain('## CI ラン監査（skip 検査）');
    expect(md).toContain('50347961667');
    expect(md).toContain('不合格');
    expect(md).toContain('スキップされた（不合格）');
    expect(md).toContain('success（合格）');
    expect(md).toContain('| 必須ジョブ | status | conclusion | 判定 |');
  });

  it('許容時は理由と「許容」をサマリーに残す（skip の黙認を防ぐ）', () => {
    const decision = auditRunJobs(jobs, { allowSkipped: true });
    const md = formatAuditSummary({
      runId: 1,
      event: 'workflow_dispatch',
      headSha: 'abc1234',
      jobs,
      decision,
      allowSkipReason: 'docs のみ変更の意図的なスキップ',
    });
    expect(md).toContain('合格');
    expect(md).toContain('許容: 意図的スキップ指定');
    expect(md).toContain('意図的なスキップ');
  });

  it('ジョブが未実行のときは not-found と表記する', () => {
    const decision = auditRunJobs([], { allowSkipped: false });
    const md = formatAuditSummary({
      runId: 2,
      event: null,
      headSha: null,
      jobs: [],
      decision,
      allowSkipReason: '',
    });
    expect(md).toContain('not-found');
    expect(md).toContain('ランにジョブが存在しない（未実行）（不合格）');
  });
});

describe('ci.yml との定数同期（ドリフト防止）', () => {
  const yml = readFileSync(
    fileURLToPath(new URL('../.github/workflows/ci.yml', import.meta.url)),
    'utf8',
  );

  it('必須ジョブ名が ci.yml のジョブ名と一致する', () => {
    for (const job of REQUIRED_JOB_NAMES) {
      expect(yml).toContain(`name: ${job}`);
    }
  });

  it('監査ジョブは常時実行（always()）で必須ジョブに依存する', () => {
    expect(yml).toContain('if: ${{ always() && !cancelled() }}');
    expect(yml).toContain('needs: [gate, verify, image-build]');
    expect(yml).toContain('scripts/ci-run-audit.ts');
  });
});