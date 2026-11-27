import { NextResponse } from 'next/server';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, query } from '@/server/db';
import { errorResponse } from '@/server/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    getLocalActor(request);
    await ensureDatabase();
    // Last-Event-ID 未添付（初回接続）は最新の後ろから開始し、全履歴の再再生を避ける。
    // ヘッダーがある場合のみそのカーソル以降を追い上げる。空・不正値も最新開始扱い。
    const header = request.headers.get('Last-Event-ID')?.trim();
    const requestedCursor = header ? Number(header) : Number.NaN;
    const initial = Number.isSafeInteger(requestedCursor) && requestedCursor >= 0
      ? requestedCursor
      : Number((await query<{ cursor: string }>('SELECT COALESCE(MAX(id), 0)::text AS cursor FROM session_events')).rows[0].cursor);
    let cursor = initial;
    const encoder = new TextEncoder();
    let closed = false;
    let polling = false;
    let lastHeartbeat = Date.now();
    let timer: ReturnType<typeof setInterval>;

    const stop = () => {
      closed = true;
      clearInterval(timer);
    };

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        // cancel 済みストリームへの enqueue は例外になる。例外を async コールバック外
        // （＝unhandled rejection）へ漏らさないここで握り潰して停止扱いにする。
        const safeEnqueue = (chunk: string) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            stop();
          }
        };
        timer = setInterval(async () => {
          if (closed || polling) return;
          polling = true;
          try {
            // #10: ペイロードはタイムライン1件分の全フィールドを持つ diff。
            // クライアントは受信行をそのまま events に差分適用でき、 disconnect 後の
            // Last-Event-ID 追い上げでも再取得が不要。kind は契約互換のため残す。
            const rows = await query<{
              id: string; session_id: string; event_type: string; summary: string;
              source: string; created_at: Date; role_label: string;
            }>(
              `SELECT ev.id, ev.session_id, ev.event_type, ev.summary, ev.source,
                 ev.created_at, sl.label AS role_label
               FROM session_events ev
               JOIN sessions se ON se.id = ev.session_id
               JOIN agent_slots sl ON sl.slot_number = se.slot_number
               WHERE ev.id > $1 ORDER BY ev.id LIMIT 100`,
              [cursor],
            );
            // query 中に cancel されたなら、その tick は何も出さない。
            if (closed) return;
            for (const row of rows.rows) {
              cursor = Number(row.id);
              safeEnqueue(`id: ${row.id}\nevent: update\ndata: ${JSON.stringify({
                id: Number(row.id),
                kind: row.event_type,
                sessionId: row.session_id,
                summary: row.summary,
                source: row.source,
                createdAt: row.created_at,
                roleLabel: row.role_label,
              })}\n\n`);
              if (closed) return;
            }
            if (Date.now() - lastHeartbeat > 15000) {
              safeEnqueue(': keep-alive\n\n');
              lastHeartbeat = Date.now();
            }
          } catch {
            safeEnqueue('event: status\ndata: {"state":"degraded"}\n\n');
          } finally {
            polling = false;
          }
        }, 1000);
      },
      cancel() {
        stop();
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  } catch (error) {
    return errorResponse(error, 'Event stream unavailable');
  }
}
