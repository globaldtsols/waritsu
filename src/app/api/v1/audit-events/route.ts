import { NextResponse } from 'next/server';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, query } from '@/server/db';
import { errorResponse } from '@/server/api';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    getLocalActor(request);
    await ensureDatabase();
    const requestedLimit = Number(new URL(request.url).searchParams.get('limit') ?? 30);
    const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 30;
    const events = await query(`
      SELECT id, actor_id, actor_role, action, target_id, details, created_at
      FROM audit_events ORDER BY created_at DESC, id DESC LIMIT $1
    `, [limit]);
    return NextResponse.json({ events: events.rows.map((row) => ({
      id: Number(row.id),
      actorId: row.actor_id,
      actorRole: row.actor_role,
      action: row.action,
      targetId: row.target_id,
      details: row.details,
      createdAt: row.created_at,
    })) });
  } catch (error) {
    return errorResponse(error, 'Audit history unavailable');
  }
}
