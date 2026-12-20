// scripts/cd-preflight.ts の純粋ロジックの単体テスト（Issue #163 §5）。
import { describe, expect, it } from 'vitest';
import {
  isValidSha,
  isValidImageDigest,
  selectPreflightRun,
  parsePreflightArgs,
} from './cd-preflight';

const VALID_SHA = 'a'.repeat(40);

describe('isValidSha', () => {
  it('40 文字の小文字 16 進を受理する', () => {
    expect(isValidSha(VALID_SHA)).toBe(true);
    expect(isValidSha('0123456789abcdef0123456789abcdef01234567')).toBe(true);
  });

  it('短縮 SHA・大文字・非 16 進・空は拒否する', () => {
    expect(isValidSha('abc1234')).toBe(false);
    expect(isValidSha(VALID_SHA.toUpperCase())).toBe(false);
    expect(isValidSha(`g${VALID_SHA.slice(1)}`)).toBe(false);
    expect(isValidSha('')).toBe(false);
  });
});

describe('isValidImageDigest', () => {
  it('sha256:<64-hex> を受理する', () => {
    expect(isValidImageDigest(`sha256:${'b'.repeat(64)}`)).toBe(true);
  });

  it('tag 参照・短縮 digest・registry 付き参照・大文字は拒否する（#163: tag 昇格禁止）', () => {
    expect(isValidImageDigest('latest')).toBe(false);
    expect(isValidImageDigest('sha256-abc')).toBe(false);
    expect(isValidImageDigest('sha256:abc')).toBe(false);
    expect(isValidImageDigest(`sha256:${'b'.repeat(63)}`)).toBe(false);
    expect(isValidImageDigest(`ghcr.io/globaldtsols/waritsu@sha256:${'b'.repeat(64)}`)).toBe(false);
    expect(isValidImageDigest(`sha256:${'B'.repeat(64)}`)).toBe(false);
  });
});

describe('selectPreflightRun', () => {
  it('ランが無ければ no-runs', () => {
    expect(selectPreflightRun([])).toEqual({ kind: 'no-runs' });
  });

  it('完了済みランがなければ in-progress（進行中 ID を記録）', () => {
    const selection = selectPreflightRun([
      { id: 2, status: 'in_progress' },
      { id: 1, status: 'queued' },
    ]);
    expect(selection).toEqual({ kind: 'in-progress', runIds: [2, 1] });
  });

  it('最新の完了済みランを ready として選ぶ（newest-first）', () => {
    const selection = selectPreflightRun([
      { id: 3, status: 'completed' },
      { id: 2, status: 'completed' },
      { id: 1, status: 'completed' },
    ]);
    expect(selection).toEqual({ kind: 'ready', runId: 3 });
  });

  it('進行中ランより古い完了済みランを選ぶ', () => {
    const selection = selectPreflightRun([
      { id: 3, status: 'in_progress' },
      { id: 2, status: 'completed' },
      { id: 1, status: 'completed' },
    ]);
    expect(selection).toEqual({ kind: 'ready', runId: 2 });
  });
});

describe('parsePreflightArgs', () => {
  it('--sha と --repo を解析する', () => {
    const opts = parsePreflightArgs(['check', '--sha', VALID_SHA, '--repo', 'owner/name'], {});
    expect(opts).toEqual({ mode: 'check', sha: VALID_SHA, repo: 'owner/name' });
  });

  it('GITHUB_REPOSITORY を既定リポジトリに使う', () => {
    const opts = parsePreflightArgs(['check', '--sha', VALID_SHA], {
      GITHUB_REPOSITORY: 'env/repo',
    });
    expect(opts).toEqual({ mode: 'check', sha: VALID_SHA, repo: 'env/repo' });
  });

  it('mode が check でなければエラー', () => {
    expect(() => parsePreflightArgs(['audit'], {})).toThrow(/mode は check/);
    expect(() => parsePreflightArgs([], {})).toThrow(/mode は check/);
  });

  it('--sha が不正（未指定・短縮・大文字）ならエラー', () => {
    expect(() => parsePreflightArgs(['check'], {})).toThrow(/--sha/);
    expect(() => parsePreflightArgs(['check', '--sha', 'abc1234'], {})).toThrow(/--sha/);
    expect(() => parsePreflightArgs(['check', '--sha', VALID_SHA.toUpperCase()], {})).toThrow(
      /--sha/,
    );
  });

  it('リポジトリ未解決ならエラー', () => {
    expect(() => parsePreflightArgs(['check', '--sha', VALID_SHA], {})).toThrow(/リポジトリ/);
  });

  it('不明な引数はエラー', () => {
    expect(() =>
      parsePreflightArgs(['check', '--sha', VALID_SHA, '--allow-skipped'], {}),
    ).toThrow(/不明な引数/);
  });
});

describe('parsePreflightArgs（validate モード）', () => {
  const DIGEST = `sha256:${'c'.repeat(64)}`;

  it('有効な digest と sha を受理する', () => {
    const opts = parsePreflightArgs(['validate', '--sha', VALID_SHA, '--digest', DIGEST], {});
    expect(opts).toEqual({ mode: 'validate', sha: VALID_SHA, digest: DIGEST });
  });

  it('tag 参照や不正 digest は拒否する', () => {
    expect(() => parsePreflightArgs(['validate', '--sha', VALID_SHA, '--digest', 'latest'], {})).toThrow(
      /昇格形式/,
    );
    expect(() =>
      parsePreflightArgs(['validate', '--sha', VALID_SHA, '--digest', 'sha256:abc'], {}),
    ).toThrow(/昇格形式/);
  });

  it('不正な sha は拒否する', () => {
    expect(() => parsePreflightArgs(['validate', '--digest', DIGEST], {})).toThrow(/--sha/);
    expect(() =>
      parsePreflightArgs(['validate', '--sha', 'abc1234', '--digest', DIGEST], {}),
    ).toThrow(/--sha/);
  });
});