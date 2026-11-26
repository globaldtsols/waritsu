// ManualHandoffPanel の「見えている稿」と「書き込める版（expectedVersion）」を
// 常に一つのアトミックな状態として扱うための同期ロジック。
//
// サーバー稿が前進した時に版だけを進めると、表示している旧稿のまま最新の版で
// 書き込み、他ウィンドウの稿を静かに上書きする（last-write-wins）。
// 逆に版を進めないと expectedVersion が陳腐化したまま 409「Handoff changed」が
// 恒久化し、再読込するまで脱出できない。
// そこで「未保存編集を保有している間は版を進めず、サーバー稿を preview として提示し、
// 取り込んだ時だけ稿と版を同時に進める」ことで、どちらの壊れ方も起きないことを保証する。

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

export type ManualHandoffSyncResult = {
  editor: ManualHandoffEditor;
  // 稿・コピー/申告状態まで揃えるべきサーバー稿。未保存編集が無い場合のみ立つ。
  applied: ManualHandoffSnapshot | null;
  // 明示的な操作で取り込むまで待たせるサーバー稿（未保存編集を保有している場合）。
  incoming: ManualHandoffSnapshot | null;
  syncedVersion: number;
  notice: string | null;
};

export function syncManualHandoff(input: {
  editor: ManualHandoffEditor;
  server: ManualHandoffSnapshot | null;
  syncedVersion: number;
}): ManualHandoffSyncResult {
  const { editor, server, syncedVersion } = input;
  const serverVersion = server?.version ?? 0;
  // 版が下がるのは取得順の入れ替えで後着した古いスナップショット。自分の書き込みの
  // 反射（serverVersion === syncedVersion）とともに無視する（preview は据え置く）。
  if (!server || serverVersion <= syncedVersion) {
    return { editor, applied: null, incoming: null, syncedVersion, notice: null };
  }
  if (editor.draft !== editor.savedText) {
    // 未保存編集を保有したまま版だけ進めない。書き込み版は表示中の稿に紐づいたままで、
    // サーバー稿は preview として提示する。保存はサーバー側の expectedVersion CAS が
    // 409 で拒否するため上書きは起きず、「取り込む」で稿と版が同時に前進して復旧できる。
    return {
      editor,
      applied: null,
      incoming: server,
      syncedVersion: serverVersion,
      notice: MANUAL_HANDOFF_CONFLICT_NOTICE,
    };
  }
  return {
    editor: { draft: server.draftText, savedText: server.draftText, version: serverVersion },
    applied: server,
    incoming: null,
    syncedVersion: serverVersion,
    notice: server.draftText === editor.draft ? null : MANUAL_HANDOFF_ADOPTED_NOTICE,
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
