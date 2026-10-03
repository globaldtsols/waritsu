import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { manualHandoffSchema } from '@/contracts/manual-handoff';
import { AuthenticationError, getLocalActor } from '@/server/auth';
import { ensureDatabase, withTransaction } from '@/server/db';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const actor = getLocalActor();
    await ensureDatabase();
    const body = manualHandoffSchema.safeParse(await request.json());
    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim();
    if (!body.success || !idempotencyKey || idempotencyKey.length > 120) {
      return NextResponse.json({ error: 'Valid handoff, version, and Idempotency-Key are required' }, { status: 422 });
    }

    const input = body.data;
    const payloadHash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const result = await withTransaction(async (client) => {
      const prior = await client.query(
        `SELECT payload_hash, action, result_version FROM manual_handoff_actions
         WHERE actor_id = $1 AND idempotency_key = $2`,
        [actor.id, idempotencyKey],
      );
      if (prior.rowCount) {
        if (prior.rows[0].payload_hash !== payloadHash) return { conflict: true as const };
        return { action: prior.rows[0].action as string, version: Number(prior.rows[0].result_version), replayed: true as const };
      }

      const session = await client.query(
        `SELECT sl.mode, se.released_at FROM sessions se
         JOIN agent_slots sl ON sl.slot_number = se.slot_number
         WHERE se.id = $1 FOR UPDATE OF se`,
        [input.sessionId],
      );
      if (!session.rowCount) return { missing: true as const };
      if (session.rows[0].mode !== 'manual') return { unsupported: true as const };
      if (session.rows[0].released_at) return { released: true as const };

      const current = await client.query(
        'SELECT draft_text, copied_at, version FROM manual_handoffs WHERE session_id = $1 FOR UPDATE',
        [input.sessionId],
      );
      const currentVersion = current.rowCount ? Number(current.rows[0].version) : 0;
      if (currentVersion !== input.expectedVersion) return { stale: true as const };
      if (input.action !== 'save' && (!current.rowCount || current.rows[0].draft_text !== input.draftText)) {
        return { draftChanged: true as const };
      }
      if (input.action === 'report_applied' && !current.rows[0].copied_at) return { notCopied: true as const };

      let nextVersion: number;
      if (input.action === 'save') {
        const saved = await client.query(
          `INSERT INTO manual_handoffs (session_id, draft_text, saved_at, reporter_id, version)
           VALUES ($1, $2, NOW(), $3, 1)
           ON CONFLICT (session_id) DO UPDATE SET draft_text = EXCLUDED.draft_text,
             saved_at = NOW(), copied_at = NULL, reported_applied_at = NULL,
             reporter_id = EXCLUDED.reporter_id, version = manual_handoffs.version + 1
           RETURNING version`,
          [input.sessionId, input.draftText, actor.id],
        );
        nextVersion = Number(saved.rows[0].version);
      } else {
        const updated = await client.query(
          input.action === 'copy'
            ? `UPDATE manual_handoffs SET copied_at = NOW(), version = version + 1
               WHERE session_id = $1 AND version = $2 AND draft_text = $3 RETURNING version`
            : `UPDATE manual_handoffs SET reported_applied_at = NOW(), reporter_id = $4, version = version + 1
               WHERE session_id = $1 AND version = $2 AND draft_text = $3 AND copied_at IS NOT NULL RETURNING version`,
          input.action === 'copy'
            ? [input.sessionId, currentVersion, input.draftText]
            : [input.sessionId, currentVersion, input.draftText, actor.id],
        );
        if (updated.rowCount !== 1) return { stale: true as const };
        nextVersion = Number(updated.rows[0].version);
      }

      await client.query(
        `INSERT INTO manual_handoff_actions (actor_id, idempotency_key, payload_hash, session_id, action, result_version)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [actor.id, idempotencyKey, payloadHash, input.sessionId, input.action, nextVersion],
      );
      await client.query(
        `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [actor.id, actor.role, `manual_handoff_${input.action}`, input.sessionId, JSON.stringify({ deliveryState: 'not_sent', version: nextVersion })],
      );
      await client.query(
        `INSERT INTO session_events (session_id, event_type, summary, source)
         VALUES ($1, $2, $3, 'manual')`,
        [input.sessionId, `manual_handoff_${input.action}`, {
          save: '手動返信案をDBへ保存。外部送信は行っていません。',
          copy: '手動返信案をクリップボードへコピーしたことを記録。配信成功ではありません。',
          report_applied: '利用者が手動反映を申告。外部での反映は未検証です。',
        }[input.action]],
      );
      return { action: input.action, version: nextVersion, replayed: false as const };
    });

    if ('conflict' in result) return NextResponse.json({ error: 'Idempotency-Key was already used with another payload' }, { status: 409 });
    if ('missing' in result) return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    if ('unsupported' in result) return NextResponse.json({ error: 'This slot does not use manual handoff' }, { status: 409 });
    if ('released' in result) return NextResponse.json({ error: 'Session is already released' }, { status: 409 });
    if ('stale' in result) return NextResponse.json({ error: 'Handoff changed; reload before continuing' }, { status: 409 });
    if ('draftChanged' in result) return NextResponse.json({ error: 'Save the current draft before copying or reporting it' }, { status: 409 });
    if ('notCopied' in result) return NextResponse.json({ error: 'Copy the saved draft before reporting manual application' }, { status: 409 });
    return NextResponse.json({ ...result, deliveryState: 'not_sent' }, { status: result.replayed ? 200 : 202 });
  } catch (error) {
    const status = error instanceof AuthenticationError ? 401 : 503;
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Manual handoff failed' }, { status });
  }
}
