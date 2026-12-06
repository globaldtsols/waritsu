import { NextResponse } from 'next/server';
import {
  APPROVAL_TTL_SETTING_KEY,
  approvalTtlSettingsPatchSchema,
  describeApprovalTtlSettings,
  validateApprovalTtlPatch,
} from '@/server/ttl-settings';
import { getLocalActor } from '@/server/auth';
import { audit, errorResponse, parseBody, requireApprover } from '@/server/api';
import { ensureDatabase, withTransaction } from '@/server/db';

export const runtime = 'nodejs';

// Issue #116: 管理者（approver ロール）が承認 TTL（既定 240 分・#81 P12 承認値）を
// 管理画面上で閲覧・更新・既定値へのリセットする（#69 Budget パターン踏襲）。
// 保存値はワークスペース全体のオーバーライドとして消費される（行なしのときのみ
// ピン中定義版の TTL にフォールバック）。TTL は秘密値ではないため値をそのまま返す。
// 監査は repo 慣例に従い audit_events に記録する（Issue 本文中の admin_audit_log は
// 本 repo に存在しないテーブル名。Issue に comment 済み）。

// GET: TTL 設定（保存値と取得元）。
export async function GET(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    await ensureDatabase();
    const result = await withTransaction(async (client) => {
      const setting = await client.query('SELECT setting_value FROM admin_settings WHERE setting_key = $1', [APPROVAL_TTL_SETTING_KEY]);
      return { settings: describeApprovalTtlSettings(setting.rowCount ? String(setting.rows[0].setting_value) : undefined) };
    });
    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error, 'Approval TTL settings unavailable');
  }
}

// PUT: 承認 TTL の更新（整数 1〜1440 分。範囲外は 422）。
export async function PUT(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    const patch = await parseBody(request, approvalTtlSettingsPatchSchema);
    const approvalTtlMinutes = validateApprovalTtlPatch(patch);
    await ensureDatabase();
    const settings = await withTransaction(async (client) => {
      // 同時更新の直列化（admin-settings:budget と同じ advisory ロック方針）。
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['admin-settings:ttl']);
      await client.query(
        `INSERT INTO admin_settings (setting_key, setting_value, updated_by, updated_at)
         VALUES ($1, $2, $3, clock_timestamp())
         ON CONFLICT (setting_key) DO UPDATE
           SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp()`,
        [APPROVAL_TTL_SETTING_KEY, String(approvalTtlMinutes), actor.id],
      );
      const next = await client.query('SELECT setting_value FROM admin_settings WHERE setting_key = $1', [APPROVAL_TTL_SETTING_KEY]);
      const status = describeApprovalTtlSettings(String(next.rows[0].setting_value));
      await audit(client, actor, 'admin_ttl_settings_updated', 'ttl', { approvalTtlMinutes: status.minutes });
      return status;
    });
    return NextResponse.json({ settings });
  } catch (error) {
    return errorResponse(error, 'Approval TTL settings update failed');
  }
}

// DELETE: TTL 設定を削除し、定義版 TTL（行なし時フォールバック）と既定 240 分に戻す。
export async function DELETE(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    await ensureDatabase();
    const result = await withTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['admin-settings:ttl']);
      const previous = await client.query('SELECT setting_value FROM admin_settings WHERE setting_key = $1', [APPROVAL_TTL_SETTING_KEY]);
      const removed = await client.query(
        'DELETE FROM admin_settings WHERE setting_key = $1 RETURNING setting_key',
        [APPROVAL_TTL_SETTING_KEY],
      );
      const removedKeys = removed.rows.map((row: { setting_key: string }) => String(row.setting_key));
      await audit(client, actor, 'admin_ttl_settings_reset', 'ttl', {
        removedKeys,
        // 破損行でも追跡できるよう保存値の生文字列をそのまま記録する（未設定は null）。
        previousApprovalTtlMinutes: previous.rowCount ? String(previous.rows[0].setting_value) : null,
      });
      return { removedKeys, settings: describeApprovalTtlSettings(undefined) };
    });
    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error, 'Approval TTL settings reset failed');
  }
}
