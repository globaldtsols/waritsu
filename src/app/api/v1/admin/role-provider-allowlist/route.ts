import { NextResponse } from 'next/server';
import { z } from 'zod';
import { providerCapabilities } from '@/contracts/agent-adapter';
import { getLocalActor } from '@/server/auth';
import { ApiError, audit, errorResponse, parseBody, requireApprover } from '@/server/api';
import { ensureDatabase, withTransaction } from '@/server/db';
import { requireIdpLedgerAccess } from '@/server/llm-permissions';

export const runtime = 'nodejs';

// Issue #48 Phase 1: ロール×provider 利用許可リストの管理（approver のみ）。
// fail-closed: 行が無い／allowed=false は Task 起動時に拒否される。
// 変更は監査に前後値を残す（role_provider_allowlist_changed）。

const putSchema = z.object({
  role: z.enum(['admin']), // Phase 1 で許可リストを管理できるロールは 'admin' のみ
  provider: z.string().trim().min(1).max(64).refine(
    (provider) => provider in providerCapabilities,
    'Unknown provider',
  ),
  allowed: z.boolean(),
});

export async function GET(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    await ensureDatabase();
    const result = await withTransaction(async (client) => {
      await requireIdpLedgerAccess(client, actor);
      return client.query(
        'SELECT role, provider, allowed, updated_by, updated_at FROM role_provider_allowlist ORDER BY role, provider',
      );
    });
    return NextResponse.json({ allowlist: result.rows });
  } catch (error) {
    return errorResponse(error, 'Role provider allowlist unavailable');
  }
}

export async function PUT(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    const body = await parseBody(request, putSchema);
    await ensureDatabase();
    await withTransaction(async (client) => {
      await requireIdpLedgerAccess(client, actor);
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['role-provider-allowlist']);
      const before = await client.query(
        'SELECT allowed FROM role_provider_allowlist WHERE role = $1 AND provider = $2',
        [body.role, body.provider],
      );
      await client.query(
        `INSERT INTO role_provider_allowlist (role, provider, allowed, updated_by, updated_at)
         VALUES ($1, $2, $3, $4, clock_timestamp())
         ON CONFLICT (role, provider) DO UPDATE
           SET allowed = EXCLUDED.allowed, updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp()`,
        [body.role, body.provider, body.allowed, actor.id],
      );
      await audit(client, actor, 'role_provider_allowlist_changed', `allowlist:${body.role}:${body.provider}`, {
        operation: before.rowCount ? 'update' : 'create',
        role: body.role,
        provider: body.provider,
        before: before.rowCount ? { allowed: before.rows[0].allowed } : null,
        after: { allowed: body.allowed },
      });
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, 'Role provider allowlist update failed');
  }
}
