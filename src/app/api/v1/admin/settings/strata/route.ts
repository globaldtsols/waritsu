import { NextResponse } from 'next/server';
import {
  STRATA_SETTING_KEYS,
  applyStrataSettingsPatch,
  describeStrataSettings,
  parseStoredSettings,
  strataEnvFromProcessEnv,
  strataSettingsPatchSchema,
} from '@/server/admin-settings';
import { getLocalActor } from '@/server/auth';
import { audit, errorResponse, parseBody, requireApprover } from '@/server/api';
import { ensureDatabase, withTransaction } from '@/server/db';

export const runtime = 'nodejs';

// Issue #94（PO 指示）: 管理者（approver ロール）が Strata エンドポイント設定を
// 管理画面上で閲覧・更新・リセットする。秘密値は返さず、設定状況のみ返す。
// DB 値は worker 起動時に env の上書きとして読み込まれる（worker/strata-runtime.ts）。

type RowClient = Parameters<Parameters<typeof withTransaction>[0]>[0];

async function readStored(client: RowClient) {
  const result = await client.query('SELECT setting_key, setting_value FROM admin_settings');
  return parseStoredSettings(result.rows.map((row: { setting_key: string; setting_value: string }) => ({
    setting_key: String(row.setting_key),
    setting_value: String(row.setting_value),
  })));
}

export async function GET(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    await ensureDatabase();
    const stored = await withTransaction(async (client) => readStored(client));
    // env は同一ホストの worker と共有するため、取得元の表示にも反映する。
    return NextResponse.json({ settings: describeStrataSettings(stored, strataEnvFromProcessEnv(process.env), process.env) });
  } catch (error) {
    return errorResponse(error, 'Strata settings unavailable');
  }
}

export async function PUT(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    const patch = await parseBody(request, strataSettingsPatchSchema);
    await ensureDatabase();
    const settings = await withTransaction(async (client) => {
      // 同時更新の直列化（admin_settings は小テーブル。ロックキーは設定群で固定）。
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['admin-settings:strata']);
      const current = await readStored(client);
      const env = strataEnvFromProcessEnv(process.env);
      const { upserts, removals, next } = applyStrataSettingsPatch(current, patch, env, process.env);
      for (const { key, value } of upserts) {
        await client.query(
          `INSERT INTO admin_settings (setting_key, setting_value, updated_by, updated_at)
           VALUES ($1, $2, $3, clock_timestamp())
           ON CONFLICT (setting_key) DO UPDATE
             SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp()`,
          [key, value, actor.id],
        );
      }
      for (const key of removals) {
        await client.query('DELETE FROM admin_settings WHERE setting_key = $1', [key]);
      }
      // 監査にはキー名と状態のみ記録する（秘密値の値は残さない）。
      await audit(client, actor, 'admin_strata_settings_updated', 'strata', {
        updatedKeys: upserts.map((entry) => entry.key),
        removedKeys: removals,
        status: describeStrataSettings(next, env, process.env),
      });
      return describeStrataSettings(next, env, process.env);
    });
    return NextResponse.json({ settings });
  } catch (error) {
    return errorResponse(error, 'Strata settings update failed');
  }
}

export async function DELETE(request: Request) {
  try {
    const actor = getLocalActor(request);
    requireApprover(actor);
    await ensureDatabase();
    const result = await withTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['admin-settings:strata']);
      // Strata キーのみを削除する（将来の他種別設定を誤って消さないようキーを限定）。
      const keys = await client.query(
        'DELETE FROM admin_settings WHERE setting_key = ANY($1) RETURNING setting_key',
        [Object.values(STRATA_SETTING_KEYS)],
      );
      const removedKeys = keys.rows.map((row: { setting_key: string }) => String(row.setting_key)).sort();
      await audit(client, actor, 'admin_strata_settings_reset', 'strata', { removedKeys });
      return { removedKeys };
    });
    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error, 'Strata settings reset failed');
  }
}
