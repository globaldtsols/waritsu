// ManualHandoffPanel の「見えている稿」と「書き込める版（expectedVersion）」を
// 常に一つのアトミックな状態として扱うための同期ロジック。
//
// サーバー稿が前進した時に版だけを進めると、表示している旧稿のまま最新の版で
// 書き込み、他ウィンドウの稿を静かに上書きする（last-write-wins）。
// 逆に版を進めないと expectedVersion が陳腐化したまま 409「Handoff changed」が
// 恒久化し、再読込するまで脱出できない。
// そこで「未保存編集を保有している間は版を進めず、サーバー稿を preview として提示し、
// 取り込んだ時だけ稿と版を同時に進める」ことで、どちらの壊れ方も起きないことを保証する。
//
// preview は「自分の稿を保持」で明示的に破棄できるが、破棄は**記録された状態**であり
// 破棄した版と同一の間だけ沈黙する。競合中の稿での書き込みは 409 で拒否されるため、
// 破棄だけを頼りにすると「preview が二度と出ないまま 409 が恒久化」する罠に戻る。
// よって書き込み版がサーバー版に遅れている限り、破棄が解けた時点の次 sync で
// 必ず preview が再表面化する。

export type ManualHandoffSnapshot = {
  draftText: string;
  savedAt: string | null;
  copiedAt: string | null;
  reportedAppliedAt: string | null;
  version: number;
};

// expectedVersion の源になる「書き込み可能な状態」。savedText と version は対になる。
export type ManualHandoffEditor = {
  draft: string;
  savedText: string;
  version: number;
};

export const MANUAL_HANDOFF_ADOPTED_NOTICE = '他ウィンドウの稿を表示に反映しました。';
export const MANUAL_HANDOFF_CONFLICT_NOTICE =
  '他ウィンドウが新しい稿を保存しました。上書き防止のため「取り込む」で反映してから保存してください。';
export const MANUAL_HANDOFF_DISMISSED_NOTICE =
  '現在の稿を保持します。このまま保存すると競合として拒否されますが、拒否されると最新の稿が再表示されます。';
export const MANUAL_HANDOFF_STALE_NOTICE =
  '他ウィンドウの更新で競合しました。自動更新で最新の稿が再表示されるまで、この稿の保存は再試行しないでください。';

export type ManualHandoffSyncInput = {
  editor: ManualHandoffEditor;
  server: ManualHandoffSnapshot | null;
  // これまでに表面化／採用／沈黙の判定を済ませた最新のサーバー版。
  syncedVersion: number;
  // 「自分の稿を保持」で明示的に破棄したサーバー版。同一版の間だけ沈黙する。
  dismissedVersion?: number | null;
};

export type ManualHandoffSyncResult = {
  editor: ManualHandoffEditor;
  // 稿・コピー/申告状態まで揃えるべきサーバー稿。未保存編集が無い場合のみ立つ。
  applied: ManualHandoffSnapshot | null;
  // 明示的な操作で取り込むまで待たせるサーバー稿（未保存編集を保有している場合）。
  incoming: ManualHandoffSnapshot | null;
  syncedVersion: number;
  notice: string | null;
};

function unchanged(input: ManualHandoffSyncInput): ManualHandoffSyncResult {
  return {
    editor: input.editor,
    applied: null,
    incoming: null,
    syncedVersion: input.syncedVersion,
    notice: null,
  };
}

// 稿・版・コピー/申告状態をサーバー稿へ同時に揃える（クリーン時パス）。
function adoptFromServer(server: ManualHandoffSnapshot, editor: ManualHandoffEditor) {
  return {
    editor: { draft: server.draftText, savedText: server.draftText, version: server.version },
    snapshot: server,
    notice: server.draftText === editor.draft ? null : MANUAL_HANDOFF_ADOPTED_NOTICE,
  };
}

export function syncManualHandoff(input: ManualHandoffSyncInput): ManualHandoffSyncResult {
  const { editor, server, syncedVersion } = input;
  const dismissedVersion = input.dismissedVersion ?? null;
  if (!server) return unchanged(input);

  const serverVersion = server.version;
  const dirty = editor.draft !== editor.savedText;
  // 表示中の稿に紐づく版がサーバー版に遅れている＝この稿では書き込めない状態。
  // この判定を syncedVersion に置き換えると「preview を破棄したまま版だけ既知」の
  // 競合が再表面化せず、409 が恒久化する。
  const serverAhead = serverVersion > editor.version;
  if (!serverAhead) return unchanged(input);

  if (serverVersion > syncedVersion) {
    // まだ誰も見ていない前進。
    if (dirty) {
      return {
        editor,
        applied: null,
        incoming: server,
        syncedVersion: serverVersion,
        notice: MANUAL_HANDOFF_CONFLICT_NOTICE,
      };
    }
    const applied = adoptFromServer(server, editor);
    return {
      editor: applied.editor,
      applied: applied.snapshot,
      incoming: null,
      syncedVersion: serverVersion,
      notice: applied.notice,
    };
  }

  if (serverVersion < syncedVersion) {
    // 取得順の入れ替えで後着した古いスナップショット。既に上位版を判定済みなので無視する
    // （古い稿で競合を再表面化させない）。
    return unchanged(input);
  }

  // serverVersion === syncedVersion かつ書き込み版は遅れている＝競合が継続中。
  if (dirty) {
    // 明示的に破棄した版のままの間だけ沈黙し、破棄が解けたら必ず再表面化する。
    if (dismissedVersion === serverVersion) return unchanged(input);
    return { editor, applied: null, incoming: server, syncedVersion, notice: MANUAL_HANDOFF_CONFLICT_NOTICE };
  }

  // 破棄後に未保存編集を元へ戻した場合、失うものが無いため安全にサーバー稿を採る。
  // ここを省くと古い版のまま 409 が再発し続ける。
  const applied = adoptFromServer(server, editor);
  return {
    editor: applied.editor,
    applied: applied.snapshot,
    incoming: null,
    syncedVersion,
    notice: applied.notice,
  };
}

// 「取り込む」押下時：稿・保存済み稿・版を丸ごとサーバー稿へ揃える。
export function adoptManualHandoff(incoming: ManualHandoffSnapshot): {
  editor: ManualHandoffEditor;
  applied: ManualHandoffSnapshot;
} {
  return {
    editor: { draft: incoming.draftText, savedText: incoming.draftText, version: incoming.version },
    applied: incoming,
  };
}

// 自分の書き込み成功：表示している稿に対して expectedVersion を必ず最新へ揃える。
export function commitManualHandoff(input: {
  editor: ManualHandoffEditor;
  syncedVersion: number;
  resultVersion: number;
}): { editor: ManualHandoffEditor; syncedVersion: number } {
  return {
    editor: { ...input.editor, version: input.resultVersion },
    syncedVersion: Math.max(input.syncedVersion, input.resultVersion),
  };
}
