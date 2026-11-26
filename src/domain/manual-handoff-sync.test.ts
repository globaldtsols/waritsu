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

  it('keeps a dismissed conflict silent only while the dismissed version is the current one', () => {
    const editor = { draft: 'Aの未保存稿', savedText: '共通の旧稿', version: 1 };
    const server = snapshot('Bが保存した稿', 2);
    const base = { editor, server, syncedVersion: 2 };

    // 破棄した版のままの間は沈黙する（ keystroke ごとに preview を再点灯させない）。
    const dismissed = syncManualHandoff({ ...base, dismissedVersion: 2 });
    expect(dismissed.incoming).toBeNull();
    expect(dismissed.notice).toBeNull();
    expect(dismissed.editor).toBe(editor);

    // 破棄が解けたら（409 受信時など）同じ版でも必ず再表面化する。ここを黙ったままだと
    // preview が二度と出ず、書き込めない版で 409 を返し続ける恒久トラップに戻る。
    expect(syncManualHandoff({ ...base, dismissedVersion: null }).incoming).toEqual(server);

    // 下位版の破棄記録は、上位版の競合を黙らせる根拠にはならない。
    expect(syncManualHandoff({ ...base, dismissedVersion: 1 }).incoming).toEqual(server);
  });

  it('does not resurface a conflict from a snapshot older than the newest one seen', () => {
    const result = syncManualHandoff({
      editor: { draft: 'Aの未保存稿', savedText: '共通の旧稿', version: 1 },
      server: snapshot('古い稿', 2),
      syncedVersion: 3,
      dismissedVersion: null,
    });

    expect(result.incoming).toBeNull();
    expect(result.notice).toBeNull();
    expect(result.syncedVersion).toBe(3);
  });

  it('adopts the server snapshot when a dismissed conflict stops being dirty', () => {
    const result = syncManualHandoff({
      editor: { draft: 'X', savedText: 'X', version: 1 },
      server: snapshot('Y', 2),
      syncedVersion: 2,
      dismissedVersion: 2,
    });

    // 破棄後に自分の編集を元へ戻したら失うものは無い。黙ったままにしておくと
    // 書き込めない版で 409 が再発し続ける。
    expect(result.editor).toEqual({ draft: 'Y', savedText: 'Y', version: 2 });
    expect(result.applied).toEqual(snapshot('Y', 2));
    expect(result.incoming).toBeNull();
  });
});
