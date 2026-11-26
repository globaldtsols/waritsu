import { createHash, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { answerSchema } from '@/contracts/interactions';
import { AuthenticationError, getLocalActor } from '@/server/auth';
import { ApiError } from '@/server/api';
import { ensureDatabase, withTransaction } from '@/server/db';

export const runtime = 'nodejs';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = getLocalActor();
    await ensureDatabase();
    const { id } = await context.params;
    const body = answerSchema.safeParse(await request.json());
    const idempotencyKey = request.headers.get('Idempotency-Key')?.trim();
    if (!body.success || !idempotencyKey || idempotencyKey.length > 120) {
      return NextResponse.json({ error: 'Valid answer, version, and Idempotency-Key are required' }, { status: 422 });
    }

    const payload = { answer: body.data.answer };
    const payloadHash = createHash('sha256').update(JSON.stringify({ ...body.data, id })).digest('hex');
    const result = await withTransaction(async (client) => {
      const prior = await client.query(
        'SELECT id, payload_hash FROM commands WHERE actor_id = $1 AND idempotency_key = $2',
        [actor.id, idempotencyKey],
      );
      if (prior.rowCount) {
        if (prior.rows[0].payload_hash !== payloadHash) return { conflict: true as const };
        return { commandId: prior.rows[0].id as string, replayed: true as const };
      }

      const owner = await client.query('SELECT session_id FROM interaction_requests WHERE id = $1', [id]);
      if (owner.rowCount) await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [owner.rows[0].session_id]);
      const interaction = await client.query(
        `SELECT ir.*, se.id AS session_id FROM interaction_requests ir
         JOIN sessions se ON se.id = ir.session_id WHERE ir.id = $1 FOR UPDATE OF ir`,
        [id],
      );
      if (!interaction.rowCount) return { missing: true as const };
      const current = interaction.rows[0];
      if (current.kind !== 'question') return { wrongKind: true as const };
      if (current.state !== 'open' || Number(current.version) !== body.data.expectedVersion) {
        return { stale: true as const };
      }
      if (new Date(current.expires_at).getTime() <= Date.now()) return { expired: true as const };

      const commandId = randomUUID();
      await client.query(
        `INSERT INTO commands (id, session_id, interaction_id, request_version, command_type, payload, payload_hash, idempotency_key, actor_id, state)
         VALUES ($1, $2, $3, $4, 'answer_question', $5::jsonb, $6, $7, $8, 'pending')`,
        [commandId, current.session_id, id, current.version, JSON.stringify(payload), payloadHash, idempotencyKey, actor.id],
      );
      const changed = await client.query(
        `UPDATE interaction_requests SET state = 'responding'
         WHERE id = $1 AND version = $2 AND state = 'open'`,
        [id, current.version],
      );
      if (changed.rowCount !== 1) throw new ApiError(409, 'Request changed; refresh before answering');
      await client.query('INSERT INTO outbox (command_id) VALUES ($1)', [commandId]);
      await client.query(
        `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
         VALUES ($1, $2, 'answer_submitted', $3, $4::jsonb)`,
        [actor.id, actor.role, id, JSON.stringify({ commandId, requestVersion: current.version })],
      );
      await client.query(
        `INSERT INTO session_events (session_id, event_type, summary)
         VALUES ($1, 'answer_received', '回答を受け付け、モック処理キューへ登録')`,
        [current.session_id],
      );
      return { commandId, replayed: false as const };
    });

    if ('conflict' in result) return NextResponse.json({ error: 'Idempotency-Key was already used with another payload' }, { status: 409 });
    if ('missing' in result) return NextResponse.json({ error: 'Request not found' }, { status: 404 });
    if ('wrongKind' in result) return NextResponse.json({ error: 'This request requires a separate approval action' }, { status: 409 });
    if ('stale' in result) return NextResponse.json({ error: 'Request changed; refresh before answering' }, { status: 409 });
    if ('expired' in result) return NextResponse.json({ error: 'Request expired' }, { status: 410 });
    return NextResponse.json({ commandId: result.commandId, state: 'pending', replayed: result.replayed }, { status: result.replayed ? 200 : 202 });
  } catch (error) {
    const status = error instanceof ApiError ? error.status : error instanceof AuthenticationError ? 401 : 503;
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Answer failed' }, { status });
  }
}
