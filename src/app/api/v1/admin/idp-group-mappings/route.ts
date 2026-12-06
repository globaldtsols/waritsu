import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getLocalActor } from '@/server/auth';
import { ApiError, audit, errorResponse, parseBody, requireApprover } from '@/server/api';
import { ensureDatabase, withTransaction } from '@/server/db';
import { requireIdpLedgerAccess } from '@/server/llm-permissions';

export const runtime = 'nodejs';

// Issue #48 Phase 1: IdPグループ→ロール台帳の管理（approver のみ）。
// 変更は監査に前後値を残す（idp_group_mapping_changed）。
// Phase 1 でマッピングできるロールは 'admin' のみ（台帳 CHECK 制約も同様）。

const upsertSchema = z.object({
  groupId: z.string().trim().min(1).max(256),
  role: z.enum(['admin']),
});

const deleteSchema = z.object({
  groupId: z.string().trim().min(1).max(256),
});

export async function GET(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    await ensureDatabase();
    const result = await withTransaction(async (client) => {
      await requireIdpLedgerAccess(client, actor);
      return client.query(
        'SELECT group_id, role, created_by, created_at, updated_by, updated_at FROM idp_group_mappings ORDER BY group_id',
      );
    });
    return NextResponse.json({ mappings: result.rows });
  } catch (error) {
    return errorResponse(error, 'IdP group mappings unavailable');
  }
}

export async function POST(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    const body = await parseBody(request, upsertSchema);
    await ensureDatabase();
    await withTransaction(async (client) => {
      await requireIdpLedgerAccess(client, actor);
      // 同時更新の直列化（台帳は小テーブル。ロックキーは固定）。
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['idp-group-mappings']);
      const before = await client.query('SELECT role FROM idp_group_mappings WHERE group_id = $1', [body.groupId]);
      await client.query(
        `INSERT INTO idp_group_mappings (group_id, role, created_by, updated_by, updated_at)
         VALUES ($1, $2, $3, $3, clock_timestamp())
         ON CONFLICT (group_id) DO UPDATE
           SET role = EXCLUDED.role, updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp()`,
        [body.groupId, body.role, actor.id],
      );
      await audit(client, actor, 'idp_group_mapping_changed', `idp-group:${body.groupId}`, {
        operation: before.rowCount ? 'update' : 'create',
        groupId: body.groupId,
        before: before.rowCount ? { role: before.rows[0].role } : null,
        after: { role: body.role },
      });
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, 'IdP group mapping update failed');
  }
}

export async function DELETE(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    const url = new URL(request.url);
    const body = await parseBody(request, deleteSchema);
    await ensureDatabase();
    await withTransaction(async (client) => {
      await requireIdpLedgerAccess(client, actor);
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['idp-group-mappings']);
      const before = await client.query('SELECT role FROM idp_group_mappings WHERE group_id = $1', [body.groupId]);
      if (!before.rowCount) throw new ApiError(404, 'IdP group mapping not found');
      await client.query('DELETE FROM idp_group_mappings WHERE group_id = $1', [body.groupId]);
      await audit(client, actor, 'idp_group_mapping_changed', `idp-group:${body.groupId}`, {
        operation: 'delete',
        groupId: body.groupId,
        before: { role: before.rows[0].role },
        after: null,
      });
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, 'IdP group mapping delete failed');
  }
}
