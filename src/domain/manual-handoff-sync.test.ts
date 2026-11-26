import { describe, expect, it } from 'vitest';
import {
  MANUAL_HANDOFF_CONFLICT_NOTICE,
  adoptManualHandoff,
  commitManualHandoff,
  syncManualHandoff,
  type ManualHandoffSnapshot,
} from './manual-handoff-sync';

function snapshot(draftText: string, version: number): ManualHandoffSnapshot {
  return { draftText, savedAt: null, copiedAt: null, reportedAppliedAt: null, version };
}

describe('manual handoff sync', () => {
  it('keeps the writable version paired with the shown draft while local edits are unsaved', () => {
    const result = syncManualHandoff({
      editor: { draft: 'Aの未保存稿', savedText: '共通の旧稿', version: 1 },
      server: snapshot('Bが保存した稿', 2),
      syncedVersion: 1,
    });

    // 版だけ前進させて表示中の旧稿を newest 版で書き込む（静かな上書き）を禁止する。
    expect(result.editor).toEqual({ draft: 'Aの未保存稿', savedText: '共通の旧稿', version: 1 });
    expect(result.applied).toBeNull();
    expect(result.incoming).toEqual(snapshot('Bが保存した稿', 2));
    expect(result.notice).toBe(MANUAL_HANDOFF_CONFLICT_NOTICE);
  });

  it('recovers a conflict by adopting the server snapshot in one step', () => {
    const incoming = snapshot('Bが保存した稿', 2);
    const adopted = adoptManualHandoff(incoming);

    expect(adopted.editor).toEqual({ draft: 'Bが保存した稿', savedText: 'Bが保存した稿', version: 2 });
    expect(adopted.applied).toBe(incoming);

    // 取り込み後は同じサーバー稿で前进が無くなり、preview が再提示されない＝409が恒久化しない。
    expect(
      syncManualHandoff({ editor: adopted.editor, server: incoming, syncedVersion: 2 }).incoming,
    ).toBeNull();
  });

  it('adopts both the text and the version when there are no local edits', () => {
    const result = syncManualHandoff({
      editor: { draft: 'X', savedText: 'X', version: 1 },
      server: snapshot('Y', 2),
      syncedVersion: 1,
    });

    // 表示テキストを揃えないまま版だけ採用すると、正しい expectedVersion で
    // 旧稿が newest 稿を静かに上書きできてしまう。
    expect(result.editor).toEqual({ draft: 'Y', savedText: 'Y', version: 2 });
    expect(result.applied).toEqual(snapshot('Y', 2));
    expect(result.notice).not.toBeNull();
  });

  it('ignores older snapshots that arrive after the newest one', () => {
    const editor = { draft: 'Y', savedText: 'Y', version: 3 };
    const result = syncManualHandoff({ editor, server: snapshot('X', 2), syncedVersion: 3 });

    expect(result.editor).toBe(editor);
    expect(result.incoming).toBeNull();
    expect(result.syncedVersion).toBe(3);
    expect(result.notice).toBeNull();
  });

  it('pairs the version with the shown draft after a successful write', () => {
    const committed = commitManualHandoff({
      editor: { draft: 'A', savedText: 'A', version: 1 },
      syncedVersion: 1,
      resultVersion: 4,
    });

    expect(committed.editor).toEqual({ draft: 'A', savedText: 'A', version: 4 });
    expect(committed.syncedVersion).toBe(4);
  });
});
