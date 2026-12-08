// scripts/ci-gate.ts の純粋ロジックの単体テスト（tinaba-ci-workflow-review）。
// AI レビュワーゲート（指名済み PR はレビュー解決まで CI 延期）の判定表を検証する。

import { describe, expect, it } from 'vitest';

import {
  classifyRun,
  decideCiGate,
  isDocsOnlyChange,
  parseAiReviewerLogins,
  DEFAULT_AI_REVIEWER_LOGINS,
  DEFAULT_STALL_HOURS,
  type CiGateInput,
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
    expect(parseAiReviewerLogins(' , ')).toEqual(DEFAULT_AI_REVIEWER_LOGINS);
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

  it('gate ジョブがまだない旧ランでも他ジョブ完了で full-ran', () => {
    const jobs: RunJobInfo[] = [
      { name: 'typecheck / unit / integration / build / e2e (Chromium)', status: 'completed', conclusion: 'success' },
    ];
    expect(classifyRun(jobs)).toBe('full-ran');
  });
});