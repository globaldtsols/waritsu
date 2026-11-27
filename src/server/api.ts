import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { PoolClient } from 'pg';
import type { z } from 'zod';
import { AuthenticationError, type LocalActor } from './auth';

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function idempotencyKeyOf(request: Request): string {
  const key = request.headers.get('Idempotency-Key')?.trim();
  if (!key || key.length > 120) throw new ApiError(422, 'Idempotency-Key is required');
  return key;
}

export function hashPayload(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export async function parseBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new ApiError(422, 'Invalid request body');
  return parsed.data;
}

export function requireApprover(actor: LocalActor): void {
  if (actor.role !== 'approver') throw new ApiError(403, 'Approver role required');
}

export async function idempotent<T extends object>(
  client: PoolClient,
  actorId: string,
  key: string,
  payloadHash: string,
  operation: () => Promise<T>,
): Promise<T & { replayed: boolean }> {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`idempotency:${actorId}:${key}`]);
  const prior = await client.query(
    'SELECT payload_hash, result FROM workflow_requests WHERE actor_id = $1 AND idempotency_key = $2',
    [actorId, key],
  );
  if (prior.rowCount) {
    if (prior.rows[0].payload_hash !== payloadHash) throw new ApiError(409, 'Idempotency-Key was already used with another payload');
    return { ...(prior.rows[0].result as T), replayed: true };
  }
  const result = await operation();
  await client.query(
    'INSERT INTO workflow_requests (actor_id, idempotency_key, payload_hash, result) VALUES ($1, $2, $3, $4::jsonb)',
    [actorId, key, payloadHash, JSON.stringify(result)],
  );
  return { ...result, replayed: false };
}

export async function audit(client: PoolClient, actor: LocalActor | { id: string; role: string }, action: string, targetId: string, details: object = {}) {
  await client.query(
    `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details) VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [actor.id, actor.role, action, targetId, JSON.stringify(details)],
  );
}

// 例外→HTTPマッピングの単一出入口（#14 / #16）。
// - ApiError は自分で選んだステータス、AuthenticationError は 401。
// - PostgreSQL エラー（sqlstate を持つ）は必ずサーバーログに制約名・sqlstate・メッセージを残す。
//   クライアント応答から原因情報を落としても調査可能にするため。
// - 23505 (unique_violation) のうち 409「同時リクエスト競合」を返すのは idempotency 台帳の
//   ユニーク制約 ((actor_id, idempotency_key)) に触れた場合のみ。他の制約違反は
//   想定外の実装バグであり、409「競合だから再試行」と誤誘導せず 503 扱いにする。
// - 想定外エラー（一時的なDB障害など）は 503 + fallback。クライアントが安全に再試行できる境界。
export function errorResponse(error: unknown, fallback: string) {
  if (error instanceof ApiError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof AuthenticationError) return NextResponse.json({ error: error.message }, { status: 401 });
  const dbError = error as { code?: unknown; constraint?: unknown; message?: unknown };
  if (typeof dbError.code === 'string') {
    console.error('[api] database error before HTTP mapping', {
      sqlstate: dbError.code,
      constraint: typeof dbError.constraint === 'string' ? dbError.constraint : undefined,
      message: typeof dbError.message === 'string' ? dbError.message : undefined,
    });
    if (dbError.code === '23505' && typeof dbError.constraint === 'string' && dbError.constraint.includes('idempotency_key')) {
      return NextResponse.json({ error: 'Conflicting concurrent request' }, { status: 409 });
    }
  }
  return NextResponse.json({ error: fallback }, { status: 503 });
}

export function accepted<T extends { replayed: boolean }>(result: T) {
  return NextResponse.json(result, { status: result.replayed ? 200 : 201 });
}
