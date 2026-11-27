import { describe, expect, it } from 'vitest';
import { applyStreamEvent, EVENT_STREAM_WINDOW, type StreamTimelineEvent } from './event-stream';

type Row = StreamTimelineEvent & { summary: string };
const event = (id: number, at: string): Row => ({
  id,
  createdAt: `2026-11-27T00:00:${at}Z`,
  summary: `event ${id}`,
});

describe('applyStreamEvent (#10 SSE差分適用)', () => {
  it('新しいイベントを先頭に差し込む', () => {
    const result = applyStreamEvent([event(2, '01')], event(3, '02'));
    expect(result.map((item) => item.id)).toEqual([3, 2]);
  });

  it('id重複（再接続後の再送）は追加せず内容を保存する', () => {
    const events = [event(5, '05'), event(4, '04')];
    const result = applyStreamEvent(events, event(5, '05'));
    expect(result).toEqual(events);
    expect(result).not.toBe(events);
  });

  it('createdAt降順・id降順を保つ（届く順が乱れても表示順は安定）', () => {
    const result = applyStreamEvent([event(10, '10')], event(9, '11'));
    expect(result.map((item) => item.id)).toEqual([9, 10]);
    const sameSecond = applyStreamEvent([event(11, '11')], event(12, '11'));
    expect(sameSecond.map((item) => item.id)).toEqual([12, 11]);
  });

  it('窓幅を超えて成長しない（全体の再取得と同じ窓に揃う）', () => {
    const base = Array.from({ length: EVENT_STREAM_WINDOW }, (_, index) =>
      event(index + 1, String(index % 60).padStart(2, '0')),
    );
    const result = applyStreamEvent(base, event(999, '59'));
    expect(result).toHaveLength(EVENT_STREAM_WINDOW);
    expect(result[0].id).toBe(999);
    expect(result.some((item) => item.id === 1)).toBe(false);
  });
});
