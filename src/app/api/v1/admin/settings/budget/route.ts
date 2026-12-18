import { NextResponse } from 'next/server';
import {
  BUDGET_SETTING_KEY,
  budgetSettingsPatchSchema,
  describeBudgetSettings,
  validateBudgetPatch,
} from '@/server/budget-settings';
import { getLocalActor } from '@/server/auth';
import { audit, errorResponse, parseBody, requireApprover } from '@/server/api';
import { ensureDatabase, withTransaction } from '@/server/db';

export const runtime = 'nodejs';

// Issue #69（P13 PO 承認 2026-11-30）: 管理者（approver ロール）が
// クラウド LLM 月次予算（既定 100,000 円/ワークスペース、UTC 暦月）を
// 管理画面上で閲覧・更新・既定値へのリセットする。
// 予算額と当月利用額は秘密ではないため値をそのまま返す。

// GET: 予算設定と当月利用状況（cost_jpy 台帳、UTC 暦月）。
export async function GET(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    await ensureDatabase();
    const result = await withTransaction(async (client) => {
      const setting = await client.query('SELECT setting_value FROM admin_settings WHERE setting_key = $1', [BUDGET_SETTING_KEY]);
      const usage = await client.query(
        // 記録件数も返す（#118 繰り越し）: 合計が 0 円のとき「未計測」と「本当に未使用」を
        // 管理画面上で区別できるようにする（HR14-05: 未取得を 0 と扱わない）。
        `SELECT COALESCE(SUM(quantity), 0)::numeric AS used_jpy, COUNT(*)::int AS record_count
         FROM usage_records
         WHERE metric = 'cost_jpy'
           AND occurred_at >= date_trunc('month', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
           AND occurred_at < (date_trunc('month', NOW() AT TIME ZONE 'UTC') + INTERVAL '1 month') AT TIME ZONE 'UTC'`,
      );
      return {
        settings: describeBudgetSettings(setting.rowCount ? String(setting.rows[0].setting_value) : undefined),
        usage: { usedJpy: Number(usage.rows[0].used_jpy), recordCount: Number(usage.rows[0].record_count) },
      };
    });
    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error, 'Budget settings unavailable');
  }
}

// PUT: 予算上限の更新（正の整数・上限 1 億円。範囲外は 422）。
export async function PUT(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    const patch = await parseBody(request, budgetSettingsPatchSchema);
    const limitJpy = validateBudgetPatch(patch);
    await ensureDatabase();
    const settings = await withTransaction(async (client) => {
      // 同時更新の直列化（admin-settings:strata と同じ advisory ロック方針）。
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['admin-settings:budget']);
      await client.query(
        `INSERT INTO admin_settings (setting_key, setting_value, updated_by, updated_at)
         VALUES ($1, $2, $3, clock_timestamp())
         ON CONFLICT (setting_key) DO UPDATE
           SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp()`,
        [BUDGET_SETTING_KEY, String(limitJpy), actor.id],
      );
      const next = await client.query('SELECT setting_value FROM admin_settings WHERE setting_key = $1', [BUDGET_SETTING_KEY]);
      const status = describeBudgetSettings(String(next.rows[0].setting_value));
      await audit(client, actor, 'admin_budget_settings_updated', 'budget', { limitJpy: status.limitJpy });
      return status;
    });
    return NextResponse.json({ settings });
  } catch (error) {
    return errorResponse(error, 'Budget settings update failed');
  }
}

// DELETE: 予算設定を削除して既定値（100,000 円）に戻す。
export async function DELETE(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    await ensureDatabase();
    const result = await withTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['admin-settings:budget']);
      const removed = await client.query(
        'DELETE FROM admin_settings WHERE setting_key = $1 RETURNING setting_key',
        [BUDGET_SETTING_KEY],
      );
      const removedKeys = removed.rows.map((row: { setting_key: string }) => String(row.setting_key));
      await audit(client, actor, 'admin_budget_settings_reset', 'budget', { removedKeys });
      return { removedKeys, settings: describeBudgetSettings(undefined) };
    });
    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error, 'Budget settings reset failed');
  }
}
