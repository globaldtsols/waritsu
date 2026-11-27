// #10: SSE 'update' はセッションイベント1件分の全フィールドを持つ diff として配信される
// （src/app/api/v1/events/route.ts）。切断後は EventSource が Last-Event-ID を自動送信し、
// サーバーが取りこぼし行を追いかけて配信するため、クライアントは全取得再読み込みなしに
// タイムラインを復元できる。この関数はその差分適用の純粋関数版。
export type StreamTimelineEvent = {
  id: number;
  createdAt: string;
};

// ダッシュボードの events は取得時 LIMIT 30。差分でも同じ窓に揃え、
// 次の全体取得との画面差を出さない。
export const EVENT_STREAM_WINDOW = 30;

// 受信イベントを保持リストへ統合する。
// - id が既存なら再送（replay/追っかけ重複）とみなして複製を返す。
// - 表示順（createdAt 降順・id 降順）を維持したまま統合し、窓幅で切る。
export function applyStreamEvent<T extends StreamTimelineEvent>(
  events: readonly T[],
  event: T,
  windowSize = EVENT_STREAM_WINDOW,
): T[] {
  if (events.some((item) => item.id === event.id)) return [...events];
  return [...events, event]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
    .slice(0, windowSize);
}
