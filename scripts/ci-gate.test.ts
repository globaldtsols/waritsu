// scripts/ci-gate.ts の純粋ロジックの単体テスト（tinaba-ci-workflow-review）。
// AI レビュワーゲート（指名済み PR はレビュー解決まで CI 延期）の判定表を検証する。

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  classifyRun,
  decideCiGate,
  isDocsOnlyChange,
  parseAiReviewerLogins,
  parseOpenPrList,
  pollSkipReason,
  toGateInput,
  touchesGateSensitiveFiles,
  DEFAULT_AI_REVIEWER_LOGINS,
  DEFAULT_STALL_HOURS,
  GATE_JOB_NAME,
  resolveCiGateConfig,
  formatCiGateConfig,
  RUN_AUDIT_JOB_NAME,
  WORKFLOW_NAME,
  type CiGateInput,
  type PrGateData,
  type PrMeta,
  type RunJobInfo,
} from './ci-gate';

const AI_LOGIN = 'copilot-pull-request-reviewer[bot]';

function baseInput(overrides: Partial<CiGateInput> = {}): CiGateInput {
  return {
    isPullRequestEvent: true,
    force: false,
    docsOnly: false,
    aiReviewerLogins: [AI_LOGIN],
    requestedReviewerLogins: [],
    reviewAuthorLogins: [],
    unresolvedThreadCount: 0,
    changesRequestedOutstanding: false,
    hoursSinceAiDesignation: null,
    stallHoursThreshold: DEFAULT_STALL_HOURS,
    ...overrides,
  };
}

describe('decideCiGate: イベント種別と force', () => {
  it('PR 以外イベント（schedule/push/dispatch）は常に実行', () => {
    const d = decideCiGate(baseInput({ isPullRequestEvent: false }));
    expect(d).toEqual({ runFull: true, reason: 'non-pr-event' });
  });

  it('force 指定なら docs/AI 指名の有無に関わらず実行', () => {
    const d = decideCiGate(
      baseInput({
        force: true,
        docsOnly: true,
        requestedReviewerLogins: [AI_LOGIN],
      }),
    );
    expect(d).toEqual({ runFull: true, reason: 'forced' });
  });
});

describe('decideCiGate: docs のみ変更', () => {
  it('docs のみなら AI レビュワーがいてもスキップ（スキップが優先）', () => {
    const d = decideCiGate(
      baseInput({
        docsOnly: true,
        requestedReviewerLogins: [AI_LOGIN],
        unresolvedThreadCount: 3,
      }),
    );
    expect(d).toEqual({ runFull: false, reason: 'docs-only' });
  });

  it('docsOnly 判定不能（null）ならスキップせず後続判定へ', () => {
    const d = decideCiGate(baseInput({ docsOnly: null }));
    expect(d).toEqual({ runFull: true, reason: 'no-ai-reviewer' });
  });
});

describe('decideCiGate: AI レビュワー不在（現状維持）', () => {
  it('AI レビュワー未指名・未レビューなら即時実行', () => {
    const d = decideCiGate(
      baseInput({ requestedReviewerLogins: ['human-reviewer'] }),
    );
    expect(d).toEqual({ runFull: true, reason: 'no-ai-reviewer' });
  });

  it('レビュワー全員が非 AI でも即時実行', () => {
    const d = decideCiGate(
      baseInput({
        requestedReviewerLogins: ['human-a', 'human-b'],
        reviewAuthorLogins: ['human-a'],
      }),
    );
    expect(d).toEqual({ runFull: true, reason: 'no-ai-reviewer' });
  });

  it('AI レビュワー一覧が空なら誰しも AI 扱いされず即時実行', () => {
    const d = decideCiGate(
      baseInput({
        aiReviewerLogins: [],
        requestedReviewerLogins: [AI_LOGIN],
      }),
    );
    expect(d).toEqual({ runFull: true, reason: 'no-ai-reviewer' });
  });
});

describe('decideCiGate: AI 指名済み・未レビュー', () => {
  it('指名直後（しきい値未満）は延期', () => {
    const d = decideCiGate(
      baseInput({
        requestedReviewerLogins: [AI_LOGIN],
        hoursSinceAiDesignation: 1,
      }),
    );
    expect(d).toEqual({ runFull: false, reason: 'awaiting-ai-review' });
  });

  it('指名から 24h 以上経過ならフォールバック実行（境界値: しきい値ちょうど）', () => {
    const d = decideCiGate(
      baseInput({
        requestedReviewerLogins: [AI_LOGIN],
        hoursSinceAiDesignation: DEFAULT_STALL_HOURS,
      }),
    );
    expect(d).toEqual({ runFull: true, reason: 'stall-fallback' });
  });

  it('停滞していても未解決スレッドがあれば延期（指摘解決を優先）', () => {
    const d = decideCiGate(
      baseInput({
        requestedReviewerLogins: [AI_LOGIN],
        hoursSinceAiDesignation: DEFAULT_STALL_HOURS + 1,
        unresolvedThreadCount: 1,
      }),
    );
    expect(d).toEqual({ runFull: false, reason: 'awaiting-ai-review' });
  });

  it('停滞していても未処理の CHANGES_REQUESTED があれば延期', () => {
    const d = decideCiGate(
      baseInput({
        requestedReviewerLogins: [AI_LOGIN],
        hoursSinceAiDesignation: DEFAULT_STALL_HOURS,
        changesRequestedOutstanding: true,
      }),
    );
    expect(d).toEqual({ runFull: false, reason: 'awaiting-ai-review' });
  });

  it('timeline 起点不明（null）なら安全側で延期', () => {
    const d = decideCiGate(
      baseInput({
        requestedReviewerLogins: [AI_LOGIN],
        hoursSinceAiDesignation: null,
      }),
    );
    expect(d).toEqual({ runFull: false, reason: 'awaiting-ai-review' });
  });
});

describe('decideCiGate: AI レビュー済み', () => {
  it('未解決スレッドがあれば延期（CHANGES_REQUESTED が無くても）', () => {
    const d = decideCiGate(
      baseInput({
        requestedReviewerLogins: [AI_LOGIN],
        reviewAuthorLogins: [AI_LOGIN],
        unresolvedThreadCount: 2,
      }),
    );
    expect(d).toEqual({ runFull: false, reason: 'unresolved-review-threads' });
  });

  it('スレッド解決済みでも CHANGES_REQUESTED 未処理なら延期', () => {
    const d = decideCiGate(
      baseInput({
        reviewAuthorLogins: [AI_LOGIN],
        unresolvedThreadCount: 0,
        changesRequestedOutstanding: true,
      }),
    );
    expect(d).toEqual({ runFull: false, reason: 'changes-requested' });
  });

  it('未解決スレッドと CHANGES_REQUESTED が両方ある場合は unresolved-review-threads を返す', () => {
    const d = decideCiGate(
      baseInput({
        reviewAuthorLogins: [AI_LOGIN],
        unresolvedThreadCount: 2,
        changesRequestedOutstanding: true,
      }),
    );
    expect(d).toEqual({ runFull: false, reason: 'unresolved-review-threads' });
  });

  it('全スレッド解決済み かつ CHANGES_REQUESTED なしなら実行', () => {
    const d = decideCiGate(
      baseInput({
        reviewAuthorLogins: [AI_LOGIN],
        unresolvedThreadCount: 0,
        changesRequestedOutstanding: false,
      }),
    );
    expect(d).toEqual({ runFull: true, reason: 'review-resolved' });
  });

  it('指名は外されたが AI のレビューがある場合はゲートが有効（指摘解決を要求）', () => {
    const d = decideCiGate(
      baseInput({
        requestedReviewerLogins: [],
        reviewAuthorLogins: [AI_LOGIN],
        unresolvedThreadCount: 1,
      }),
    );
    expect(d).toEqual({ runFull: false, reason: 'unresolved-review-threads' });
  });
});

describe('isDocsOnlyChange', () => {
  it('空ファイル一覧は判定不能（null）', () => {
    expect(isDocsOnlyChange([])).toBeNull();
  });

  it('docs/** と **.md のみなら true', () => {
    expect(isDocsOnlyChange(['docs/design.md', 'README.md', 'docs/sub/x.md'])).toBe(true);
  });

  it('コード変更が混ざれば false', () => {
    expect(isDocsOnlyChange(['docs/design.md', 'src/app.ts'])).toBe(false);
  });

  it('.yml は docs 扱いしない', () => {
    expect(isDocsOnlyChange(['.github/workflows/ci.yml'])).toBe(false);
  });
});

describe('parseAiReviewerLogins', () => {
  it('未設定時は既定 login を返す', () => {
    expect(parseAiReviewerLogins(undefined)).toEqual(DEFAULT_AI_REVIEWER_LOGINS);
    expect(parseAiReviewerLogins('')).toEqual(DEFAULT_AI_REVIEWER_LOGINS);
  });

  it('設定済みだが有効な login を持たない場合はエラー（既定に黙って戻さない）', () => {
    expect(() => parseAiReviewerLogins(' , ')).toThrow();
    expect(() => parseAiReviewerLogins(',\n')).toThrow();
  });

  it('カンマ/改行区切りを trim・重複除去して解釈する', () => {
    expect(
      parseAiReviewerLogins(` ${AI_LOGIN},\nfoo[bot], ${AI_LOGIN} `),
    ).toEqual([AI_LOGIN, 'foo[bot]']);
  });
});

describe('classifyRun', () => {
  const gate: RunJobInfo = { name: 'CI gate (AI review gate)', status: 'completed', conclusion: 'success' };

  it('gate 以外のジョブが success 済みなら full-ran', () => {
    const jobs: RunJobInfo[] = [
      gate,
      { name: 'typecheck / unit / integration / build / e2e (Chromium)', status: 'completed', conclusion: 'success' },
      { name: 'image-build', status: 'completed', conclusion: 'success' },
    ];
    expect(classifyRun(jobs)).toBe('full-ran');
  });

  it('gate 成功・他ジョブが進行中なら running', () => {
    const jobs: RunJobInfo[] = [
      gate,
      { name: 'typecheck / unit / integration / build / e2e (Chromium)', status: 'in_progress', conclusion: null },
    ];
    expect(classifyRun(jobs)).toBe('running');
  });

  it('gate 以降のジョブが全て skipped なら gate-skipped（再評価してよい）', () => {
    const jobs: RunJobInfo[] = [
      gate,
      { name: 'typecheck / unit / integration / build / e2e (Chromium)', status: 'completed', conclusion: 'skipped' },
      { name: 'image-build', status: 'completed', conclusion: 'skipped' },
    ];
    expect(classifyRun(jobs)).toBe('gate-skipped');
  });

  it('gate ジョブ失敗なら gate-failed（再 dispatch しない）', () => {
    const jobs: RunJobInfo[] = [
      { name: 'CI gate (AI review gate)', status: 'completed', conclusion: 'failure' },
      { name: 'typecheck / unit / integration / build / e2e (Chromium)', status: 'completed', conclusion: 'skipped' },
    ];
    expect(classifyRun(jobs)).toBe('gate-failed');
  });

  it('skip 監査ジョブは分類対象外（スキップ時 gate-skipped のまま＝ポーラーが dispatch できる）', () => {
    const audit: RunJobInfo = { name: RUN_AUDIT_JOB_NAME, status: 'completed', conclusion: 'success' };
    const jobs: RunJobInfo[] = [
      gate,
      { name: 'typecheck / unit / integration / build / e2e (Chromium)', status: 'completed', conclusion: 'skipped' },
      { name: 'image-build', status: 'completed', conclusion: 'skipped' },
      audit,
    ];
    expect(classifyRun(jobs)).toBe('gate-skipped');
  });

  it('skip 監査ジョブが失敗していても gate-skipped（分類はフル CI の実行有無のみ）', () => {
    const jobs: RunJobInfo[] = [
      gate,
      { name: 'typecheck / unit / integration / build / e2e (Chromium)', status: 'completed', conclusion: 'skipped' },
      { name: RUN_AUDIT_JOB_NAME, status: 'completed', conclusion: 'failure' },
    ];
    expect(classifyRun(jobs)).toBe('gate-skipped');
  });

  it('skip 監査ジョブの進行中は running と扱わない（他ジョブが success なら full-ran）', () => {
    const jobs: RunJobInfo[] = [
      gate,
      { name: 'typecheck / unit / integration / build / e2e (Chromium)', status: 'completed', conclusion: 'success' },
      { name: 'Docker image build (Dockerfile)', status: 'completed', conclusion: 'success' },
      { name: RUN_AUDIT_JOB_NAME, status: 'in_progress', conclusion: null },
    ];
    expect(classifyRun(jobs)).toBe('full-ran');
  });

  it('gate ジョブがまだない旧ランでも他ジョブ完了で full-ran', () => {
    const jobs: RunJobInfo[] = [
      { name: 'typecheck / unit / integration / build / e2e (Chromium)', status: 'completed', conclusion: 'success' },
    ];
    expect(classifyRun(jobs)).toBe('full-ran');
  });

  it('ジョブ一覧が空（ラン直後）なら running（gate-skipped 誤分類＝二重 dispatch を防ぐ）', () => {
    expect(classifyRun([])).toBe('running');
  });

  it('gate ジョブ自体が進行中なら running（後続ジョブ未生成でも二重 dispatch を防ぐ）', () => {
    const jobs: RunJobInfo[] = [
      { name: 'CI gate (AI review gate)', status: 'in_progress', conclusion: null },
    ];
    expect(classifyRun(jobs)).toBe('running');
  });
});

describe('touchesGateSensitiveFiles', () => {
  it('.github/workflows 配下とゲート判定スクリプトを検出する', () => {
    expect(touchesGateSensitiveFiles(['.github/workflows/ci.yml'])).toBe(true);
    expect(touchesGateSensitiveFiles(['scripts/ci-gate.ts'])).toBe(true);
    // skip 監査スクリプトもゲート判定の一部（自動 dispatch 対象外にする）。
    expect(touchesGateSensitiveFiles(['scripts/ci-run-audit.ts'])).toBe(true);
    expect(
      touchesGateSensitiveFiles(['README.md', 'scripts/ci-gate.test.ts']),
    ).toBe(false);
    expect(touchesGateSensitiveFiles([])).toBe(false);
  });
});

describe('resolveCiGateConfig', () => {
  it('リポジトリ変数（環境変数）が指定されればその値と出所を返す', () => {
    const config = resolveCiGateConfig(`${AI_LOGIN},devin-ai-integration[bot]`, '12');
    expect(config.aiReviewerLogins).toEqual([AI_LOGIN, 'devin-ai-integration[bot]']);
    expect(config.aiReviewerLoginsSource).toBe('repository-variable');
    expect(config.stallHours).toBe(12);
    expect(config.stallHoursSource).toBe('environment');
  });

  it('未設定なら既定値へフォールバックし、出所を default とする', () => {
    const config = resolveCiGateConfig(undefined, undefined);
    expect(config.aiReviewerLogins).toEqual(DEFAULT_AI_REVIEWER_LOGINS);
    expect(config.aiReviewerLoginsSource).toBe('default');
    expect(config.stallHours).toBe(DEFAULT_STALL_HOURS);
    expect(config.stallHoursSource).toBe('default');
  });

  it('空文字・0・非数は「未設定」として扱う（既存の || 動作を維持）', () => {
    const config = resolveCiGateConfig('   ', '0');
    expect(config.aiReviewerLoginsSource).toBe('default');
    expect(config.stallHours).toBe(DEFAULT_STALL_HOURS);
    expect(config.stallHoursSource).toBe('default');
    expect(resolveCiGateConfig(undefined, 'abc').stallHours).toBe(DEFAULT_STALL_HOURS);
  });

  it('--stall-hours 指定時は出所を command-line とする', () => {
    const config = resolveCiGateConfig(undefined, undefined, true);
    expect(config.stallHoursSource).toBe('command-line');
  });

  it('整形結果は grep しやすい key=value になる（既存キー ai_reviewer_logins= を維持）', () => {
    const line = formatCiGateConfig(
      resolveCiGateConfig(`${AI_LOGIN}`, undefined),
      30,
    );
    expect(line).toContain(`ai_reviewer_logins=${AI_LOGIN}`);
    expect(line).toContain('ai_reviewer_logins_source=repository-variable');
    expect(line).toContain('stall_hours=30');
    expect(line).toContain('stall_hours_source=default');
  });
});

describe('toGateInput', () => {
  function prData(overrides: Partial<PrGateData> = {}): PrGateData {
    return {
      number: 1,
      baseRefName: 'main',
      headRefName: 'feature',
      headSha: 'abc123',
      headRepoFullName: 'owner/repo',
      isDraft: false,
      createdAt: '2026-12-08T00:00:00Z',
      reviewDecision: null,
      requestedReviewerLogins: [],
      reviewAuthorLogins: [],
      changedFiles: [],
      unresolvedThreadCount: 0,
      hoursSinceAiDesignation: null,
      ...overrides,
    };
  }
  const opts = {
    isPullRequestEvent: true,
    force: false,
    aiReviewerLogins: [AI_LOGIN],
    stallHours: DEFAULT_STALL_HOURS,
  };

  it('CHANGES_REQUESTED のみ changesRequestedOutstanding を立てる', () => {
    expect(
      toGateInput(prData({ reviewDecision: 'CHANGES_REQUESTED' }), opts)
        .changesRequestedOutstanding,
    ).toBe(true);
    expect(
      toGateInput(prData({ reviewDecision: 'APPROVED' }), opts)
        .changesRequestedOutstanding,
    ).toBe(false);
    expect(
      toGateInput(prData({ reviewDecision: null }), opts)
        .changesRequestedOutstanding,
    ).toBe(false);
  });

  it('変更ファイルから docsOnly を導出する（docs のみ true・コード混在 false・空 null）', () => {
    expect(toGateInput(prData({ changedFiles: ['docs/a.md'] }), opts).docsOnly).toBe(true);
    expect(
      toGateInput(prData({ changedFiles: ['src/a.ts'] }), opts).docsOnly,
    ).toBe(false);
    expect(toGateInput(prData({ changedFiles: [] }), opts).docsOnly).toBeNull();
  });

  it('スレッド数・停滞時間・指名 login をそのまま引き継ぐ', () => {
    const input = toGateInput(
      prData({
        unresolvedThreadCount: 3,
        hoursSinceAiDesignation: 5.5,
        requestedReviewerLogins: [AI_LOGIN],
      }),
      opts,
    );
    expect(input.unresolvedThreadCount).toBe(3);
    expect(input.hoursSinceAiDesignation).toBe(5.5);
    expect(input.requestedReviewerLogins).toEqual([AI_LOGIN]);
    expect(input.stallHoursThreshold).toBe(DEFAULT_STALL_HOURS);
  });
});

describe('ci.yml との定数同期（ドリフト防止）', () => {
  it('ci.yml に WORKFLOW_NAME・GATE_JOB_NAME・skip 監査ジョブ名がそのまま含まれる', () => {
    const yml = readFileSync(
      fileURLToPath(new URL('../.github/workflows/ci.yml', import.meta.url)),
      'utf8',
    );
    expect(yml).toContain(`name: ${GATE_JOB_NAME}`);
    expect(yml).toMatch(/^name: CI$/m);
    expect(yml).toContain(`name: ${RUN_AUDIT_JOB_NAME}`);
  });
});

function basePrMeta(overrides: Partial<PrMeta> = {}): PrMeta {
  return {
    number: 1,
    baseRefName: 'main',
    headRefName: 'feature/x',
    headSha: 'abc123',
    headRepoFullName: 'globaldtsols/waritsu',
    isDraft: false,
    createdAt: '2026-12-16T00:00:00Z',
    ...overrides,
  };
}

describe('parseOpenPrList', () => {
  it('複数行の JSONL を PrMeta 一覧へ変換する', () => {
    const out = [
      '{"number":10,"baseRefName":"main","headRefName":"a","headSha":"s1","headRepoFullName":"globaldtsols/waritsu","isDraft":false,"createdAt":"2026-12-16T00:00:00Z"}',
      '{"number":11,"baseRefName":"main","headRefName":"b","headSha":"s2","headRepoFullName":null,"isDraft":true,"createdAt":"2026-12-16T01:00:00Z"}',
    ].join('\n');
    const prs = parseOpenPrList(out);
    expect(prs).toHaveLength(2);
    expect(prs[0]!.number).toBe(10);
    expect(prs[1]!.headRepoFullName).toBeNull();
    expect(prs[1]!.isDraft).toBe(true);
  });

  it('空文字列と空行をスキップする', () => {
    expect(parseOpenPrList('')).toEqual([]);
    expect(parseOpenPrList('\n  \n')).toEqual([]);
    const out =
      '\n{"number":1,"baseRefName":"main","headRefName":"a","headSha":"s","headRepoFullName":"o/r","isDraft":false,"createdAt":"2026-12-16T00:00:00Z"}\n\n';
    expect(parseOpenPrList(out)).toHaveLength(1);
  });

  it('壊れた JSON 行は黙って切り捨てず例外にする', () => {
    expect(() => parseOpenPrList('{"number":1,')).toThrow();
  });
});

describe('pollSkipReason', () => {
  it('base が main 以外はスキップ', () => {
    expect(pollSkipReason(basePrMeta({ baseRefName: 'develop' }), 'o/r')).toBe(
      'base-not-main',
    );
  });

  it('draft はスキップ', () => {
    expect(pollSkipReason(basePrMeta({ isDraft: true }), 'o/r')).toBe('draft');
  });

  it('head リポジトリ削除済み（null）はスキップ（dispatch 不可）', () => {
    expect(
      pollSkipReason(basePrMeta({ headRepoFullName: null }), 'o/r'),
    ).toBe('head-repo-deleted');
  });

  it('fork（same-repo 以外）はスキップ', () => {
    expect(
      pollSkipReason(basePrMeta({ headRepoFullName: 'other/repo' }), 'o/r'),
    ).toBe('fork');
  });

  it('same-repo・main ベース・non-draft は dispatch 候補（null）', () => {
    expect(
      pollSkipReason(basePrMeta({ headRepoFullName: 'o/r' }), 'o/r'),
    ).toBeNull();
  });
});