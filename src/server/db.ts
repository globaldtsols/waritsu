import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Client, Pool, type PoolClient, type QueryResult } from 'pg';
import { ensureAuthSecrets } from './auth-secrets';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is required');
}

// Issue #159(c): DDL（migration）と runtime の接続分離。
// runtime プール（API/worker/session-registry）は DATABASE_URL（DML のみ権限の role）を使い、
// migration クライアントのみ DATABASE_URL_DDL（DDL 権限を持つ role）を使う。
// 未設定時は DATABASE_URL にフォールバックする（ローカル・既存 check スクリプトの
// 単一 URL 構成との後方互換）。production では runtime role に DDL 権限を与えない。
const databaseDdlUrl = process.env.DATABASE_URL_DDL ?? databaseUrl;

export const pool = new Pool({ connectionString: databaseUrl, max: 10 });

// 設計 §10 (B8): ワーカー／strata ドライバ専用プール。タイムアウト-less 共有プールでの
// ハング防止のため、文・ロック・アイドルトランザクションに上限制限を課す。
// （FI-T01 の lock_timeout 境界性もここに依存。API プールは mock 互換据え置き。）
export const workerPool = new Pool({
  connectionString: databaseUrl,
  max: 5,
  options: '-c statement_timeout=15000 -c lock_timeout=5000 -c idle_in_transaction_session_timeout=30000',
});

// #36: プール 2 つの整合。idle 接続が外から殺される（check スクリプト末尾の
// DROP DATABASE ... WITH (FORCE) 等、FATAL 57P01）のは想定なので、pool の 'error'
// イベントでクラッシュしないようログに留める。また pool.end() で workerPool も
// 終了させる（既存 check スクリプトは pool のみ end するため、残り handle なしで
// 終了できるようにする）。
pool.on('error', (error) => console.error('idle api pool client error:', error.message));
workerPool.on('error', (error) => console.error('idle worker pool client error:', error.message));
const endApiPool = pool.end.bind(pool);
pool.end = (() => Promise.all([endApiPool(), workerPool.end()]).then(() => undefined)) as unknown as typeof pool.end;

let initialization: Promise<void> | undefined;

export function query<T extends object = Record<string, unknown>>(
  text: string,
  values?: unknown[],
): Promise<QueryResult<T>> {
  return pool.query<T>(text, values);
}

export async function withTransaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function workerQuery<T extends object = Record<string, unknown>>(
  text: string,
  values?: unknown[],
): Promise<QueryResult<T>> {
  return workerPool.query<T>(text, values);
}

export async function withWorkerTransaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await workerPool.connect();
  try {
    await client.query('BEGIN');
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    // EE R6 major: ROLLBACK 自身の例外（ECONNRESET 等）で元の例外をマスクしない。
    // COMMIT 失敗の元 SQLSTATE（in-doubt の合図）が呼び出し側へ届くことが重要。
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// トランスザクションヘルパ（専用 Client 用:マイグレーション／シードの withTransaction 相当）。
async function withClientTransaction<T>(
  client: Client,
  operation: (c: PoolClient) => Promise<T>,
): Promise<T> {
  await client.query('BEGIN');
  try {
    const result = await operation(client as unknown as PoolClient);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

export function ensureDatabase(): Promise<void> {
  initialization ??= initializeDatabase().catch((error: unknown) => {
    initialization = undefined;
    throw error;
  });
  // Issue #158: 認証4変数の Key Vault 解決（azure-keyvault モードのみ・初回1度）。
  // DB 初期化とは独立して走らせ、解決失敗はリクエスト側で fail-closed になる。
  void ensureAuthSecrets().catch(() => {
    // 失敗はキャッシュ未設定のまま残す（auth.ts の accessor は「未設定」扱いで 503 等になる）。
  });
  return initialization;
}

async function initializeDatabase(): Promise<void> {
  const migrations = [
    { version: '001_initial_schema', file: 'schema.sql' },
    { version: '002_manual_handoffs', file: 'migrations/002_manual_handoffs.sql' },
    { version: '003_workflow', file: 'migrations/003_workflow.sql' },
    { version: '004_harness', file: 'migrations/004_harness.sql' },
    { version: '005_tool_receipts', file: 'migrations/005_tool_receipts.sql' },
    { version: '006_usage_ledger', file: 'migrations/006_usage_ledger.sql' },
    { version: '007_child_agent_isolation', file: 'migrations/007_child_agent_isolation.sql' },
    { version: '008_p13_approved_limits', file: 'migrations/008_p13_approved_limits.sql' },
    { version: '009_strata_runtime', file: 'migrations/009_strata_runtime.sql' },
    { version: '010_hr13_revoked', file: 'migrations/010_hr13_revoked.sql' },
    { version: '011_execution_lease', file: 'migrations/011_execution_lease.sql' },
    { version: '012_execution_lease_owner', file: 'migrations/012_execution_lease_owner.sql' },
    { version: '013_admin_settings', file: 'migrations/013_admin_settings.sql' },
    { version: '014_approval_ttl', file: 'migrations/014_approval_ttl.sql' },
    { version: '015_cloud_budget', file: 'migrations/015_cloud_budget.sql' },
    { version: '016_idp_llm_permissions', file: 'migrations/016_idp_llm_permissions.sql' },
    { version: '017_auth_sessions', file: 'migrations/017_auth_sessions.sql' },
    { version: '018_kill_switch', file: 'migrations/018_kill_switch.sql' },
    { version: '019_login_throttle', file: 'migrations/019_login_throttle.sql' },
  ];
  // §10 (B8): マイグレーションとシードはプール外・タイムアウト-less の専用 Client で実行
  // （プール側 statement_timeout で DDL が切れる事故を防ぐ。設計 §10 の ensureDatabase 分離）。
  // Issue #159(c): マイグレーション（DDL）は DATABASE_URL_DDL の接続で実行する。
  // シードは DML のみなので runtime 接続（databaseUrl）のまま据え置く。
  const migrationClient = new Client({ connectionString: databaseDdlUrl });
  await migrationClient.connect();
  try {
    await migrationClient.query('SELECT pg_advisory_lock(74820161001::bigint)');
    await migrationClient.query('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    for (const migration of migrations) {
      const applied = await migrationClient.query('SELECT 1 FROM schema_migrations WHERE version = $1', [migration.version]);
      if (!applied.rowCount) {
        const sql = await readFile(path.join(process.cwd(), 'db', migration.file), 'utf8');
        await migrationClient.query('BEGIN');
        try {
          await migrationClient.query(sql);
          await migrationClient.query('INSERT INTO schema_migrations (version) VALUES ($1)', [migration.version]);
          await migrationClient.query('COMMIT');
        } catch (error) {
          await migrationClient.query('ROLLBACK');
          throw error;
        }
      }
    }
  } finally {
    await migrationClient.query('SELECT pg_advisory_unlock(74820161001::bigint)').catch(() => undefined);
    await migrationClient.end().catch(() => undefined);
  }

  const seedClient = new Client({ connectionString: databaseUrl });
  await seedClient.connect();
  try {
    await withClientTransaction(seedClient, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(74820161001::bigint)');
    await client.query(`
      INSERT INTO agent_slots (slot_number, role, label, provider, mode)
      VALUES
        (1, 'executive', '執行役', 'mock', 'mock'),
        (2, 'pdm', 'PdM', 'mock', 'mock'),
        (3, 'pm', 'PM', 'mock', 'mock'),
        (4, 'engineer', '実装エンジニア', 'mock', 'mock'),
        (5, 'reviewer', '検証・レビュー', 'genspark_manual', 'manual')
      ON CONFLICT (slot_number) DO NOTHING
    `);
    await client.query("UPDATE agent_slots SET provider = 'genspark_manual', mode = 'manual' WHERE slot_number = 5 AND provider = 'mock'");

    await client.query(`
      INSERT INTO tasks (id, title, status, priority, assignee_slot, updated_at)
      VALUES
        ('task-brief', '企画と業務要求を整理する', 'in_progress', '高', 1, NOW() - INTERVAL '12 minutes'),
        ('task-acceptance', '受入条件をレビューする', 'review_pending', '高', 2, NOW() - INTERVAL '9 minutes'),
        ('task-plan', '実装作業を分解する', 'in_progress', '中', 3, NOW() - INTERVAL '6 minutes'),
        ('task-question', '一覧画面の空状態を実装する', 'in_progress', '高', 4, NOW() - INTERVAL '3 minutes'),
        ('task-manual', '手動連携の返信案を確認する', 'in_progress', '中', 5, NOW() - INTERVAL '1 minute'),
        ('task-queue', 'アクセシビリティを検証する', 'queued', '中', NULL, NOW()),
        ('task-queue-followup', 'レビュー指摘を確認する', 'queued', '低', NULL, NOW())
      ON CONFLICT (id) DO NOTHING
    `);

    await client.query(`
      INSERT INTO sessions (id, slot_number, task_id, state, started_at, last_response_at, last_synced_at)
      VALUES
        ('session-executive', 1, 'task-brief', 'waiting_approval', NOW() - INTERVAL '18 minutes', NOW() - INTERVAL '2 minutes', NOW() - INTERVAL '20 seconds'),
        ('session-pdm', 2, 'task-acceptance', 'waiting_approval', NOW() - INTERVAL '15 minutes', NOW() - INTERVAL '4 minutes', NOW() - INTERVAL '35 seconds'),
        ('session-pm', 3, 'task-plan', 'running', NOW() - INTERVAL '11 minutes', NOW() - INTERVAL '1 minute', NOW() - INTERVAL '50 seconds'),
        ('session-engineer', 4, 'task-question', 'waiting_input', NOW() - INTERVAL '8 minutes', NOW() - INTERVAL '45 seconds', NOW() - INTERVAL '45 seconds'),
        ('session-manual', 5, 'task-manual', 'waiting_input', NOW() - INTERVAL '5 minutes', NULL, NOW() - INTERVAL '1 minute')
      ON CONFLICT (id) DO NOTHING
    `);

    await client.query(`
      INSERT INTO slot_reservations (slot_number, session_id)
      VALUES (1, 'session-executive'), (2, 'session-pdm'), (3, 'session-pm'), (4, 'session-engineer'), (5, 'session-manual')
      ON CONFLICT (session_id) DO NOTHING
    `);

    await client.query(`
      INSERT INTO interaction_requests (id, session_id, kind, title, prompt, options, state, version, expires_at)
      VALUES
        ('request-permission', 'session-pdm', 'permission', '権限の確認', 'テスト環境へ変更を反映してよいですか？', '["許可する", "差し戻す"]'::jsonb, 'open', 1, NOW() + INTERVAL '1 day'),
        ('request-budget', 'session-executive', 'budget', '予算上限の確認', 'このモック実行の上限を5 ACU増やしますか？', '["5 ACUを承認する", "現在の上限を維持"]'::jsonb, 'open', 1, NOW() + INTERVAL '1 day'),
        ('request-question', 'session-engineer', 'question', '表示項目の確認', '一覧の初期表示はどちらを優先しますか？', '["更新日時が新しい順", "優先度が高い順"]'::jsonb, 'open', 1, NOW() + INTERVAL '1 day')
      ON CONFLICT (id) DO NOTHING
    `);

    await client.query(`
      INSERT INTO agent_definition_versions (id, role, version_number, instructions, model, allowed_tools, max_tool_calls, status, created_by)
      VALUES
        ('agentdef-executive-v1', 'executive', 1, 'デモ: 目的と制約から企画・業務要求の草案を作る', 'mock-model-v1', '{}', 0, 'active', 'seed'),
        ('agentdef-pdm-v1', 'pdm', 1, 'デモ: 承認済み業務要求から開発要件と受入条件を作る', 'mock-model-v1', '{}', 0, 'active', 'seed'),
        ('agentdef-pm-v1', 'pm', 1, 'デモ: 承認済み開発要件からTaskと依存関係を作る', 'mock-model-v1', '{}', 0, 'active', 'seed'),
        ('agentdef-engineer-v1', 'engineer', 1, 'デモ: 割り当てられたTaskを実装し、承認付きToolだけを使う', 'mock-model-v1', '{mock_ticket_update}', 3, 'active', 'seed'),
        ('agentdef-reviewer-v1', 'reviewer', 1, 'デモ: 受入条件に対する検証結果を作る', 'mock-model-v1', '{}', 0, 'active', 'seed')
      ON CONFLICT (id) DO NOTHING
    `);
    await client.query(`
      INSERT INTO tool_definitions (name, description, side_effect, requires_approval, enabled)
      VALUES ('mock_ticket_update', 'デモ: 模擬チケットの状態とコメントを更新する（外部送信なし）', 'external_write', TRUE, TRUE)
      ON CONFLICT (name) DO NOTHING
    `);
    await client.query(`
      INSERT INTO mock_tickets (ticket_id, status, comment)
      VALUES ('DEMO-101', 'open', 'デモ用の模擬チケット'), ('DEMO-102', 'open', 'デモ用の模擬チケット')
      ON CONFLICT (ticket_id) DO NOTHING
    `);
    // P13 承認値反映（Issue #68）: engineer の Tool 呼出し回数上限 3→5 は新定義版 v2 で適用
    // （稼働中セッションの定義ピンは変わらない）。v2 を active 化し v1 は retired。
    // 冪等性・安全性のガード:
    // - INSERT は engineer の version_number=2 が未使用の時だけ（API 経由で作成済みの連番と
    //   衝突して UNIQUE (role, version_number) で 23505 を raise し全 API を 500 化しないため）。
    // - v1→retire は v2 が draft（＝未プロモーション）の時だけ実施（運用者が v1 に戻した
    //   ロールバック状態を再起動で黙って巻き戻さないため。プロモーションは 1 度のみ）。
    await client.query(`
      INSERT INTO agent_definition_versions (id, role, version_number, instructions, model, allowed_tools, max_tool_calls, work_type, status, created_by)
      SELECT 'agentdef-engineer-v2', 'engineer', 2, 'デモ: 割り当てられたTaskを実装し、承認付きToolだけを使う（P13 承認: Tool 呼出し上限 5）', 'mock-model-v1', '{mock_ticket_update}', 5, 'code_development', 'draft', 'seed'
      WHERE NOT EXISTS (SELECT 1 FROM agent_definition_versions WHERE role = 'engineer' AND version_number = 2)
      ON CONFLICT (id) DO NOTHING
    `);
    await client.query("UPDATE agent_definition_versions SET status = 'retired' WHERE id = 'agentdef-engineer-v1' AND status = 'active' AND EXISTS (SELECT 1 FROM agent_definition_versions WHERE id = 'agentdef-engineer-v2' AND status = 'draft')");
    // active 化は「他に active な engineer 版が無い」時だけ（運用が手動 SQL で選んだ active 版を
    // seed が置き換えず、partial unique に抵触してシードごと abortする事も防ぐ）。
    // 実際に昇格が効いた時だけ監査を残す（Tool 呼出し 3→5 の発火点を追えるようにする）。
    const promoted = await client.query("UPDATE agent_definition_versions SET status = 'active' WHERE id = 'agentdef-engineer-v2' AND status = 'draft' AND NOT EXISTS (SELECT 1 FROM agent_definition_versions e WHERE e.role = 'engineer' AND e.status = 'active')");
    if ((promoted.rowCount ?? 0) > 0) {
      await client.query(
        `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details) VALUES ('system', 'system', 'agent_definition_activated', 'agentdef-engineer-v2', $1::jsonb)`,
        [JSON.stringify({ role: 'engineer', previousId: 'agentdef-engineer-v1', triggeredBy: 'seed' })],
      );
    }
    // 稼働時間上限は定義では持たず P13 承認マトリクス（usage_limit_policies）に置く（max_active_minutes=0）。
    // 作業種別は engineer のみコード開発。定義値>0 はマトリクスより厳しい上限としてのみ設定する。
    await client.query("UPDATE agent_definition_versions SET work_type = 'non_code_development' WHERE role <> 'engineer' AND created_by = 'seed' AND work_type = 'code_development'");

    await client.query(`
      UPDATE sessions se SET agent_definition_version_id = d.id, model = d.model
      FROM agent_slots sl, agent_definition_versions d
      WHERE sl.slot_number = se.slot_number AND d.role = sl.role AND d.status = 'active'
        AND se.agent_definition_version_id IS NULL AND se.released_at IS NULL
    `);

    await client.query(`
      INSERT INTO session_events (session_id, event_type, summary)
      SELECT seed.session_id, seed.event_type, seed.summary FROM (VALUES
        ('session-executive', 'message', '目的と対象ユーザーの整理を開始'),
        ('session-pdm', 'approval_requested', 'テスト環境への反映について承認を要求'),
        ('session-pm', 'progress', '3件の作業と依存関係を作成'),
        ('session-engineer', 'question_asked', '一覧の並び順について確認中'),
        ('session-manual', 'manual_handoff_ready', '手動連携の返信案を準備できます。外部送信は行いません。')
      ) AS seed(session_id, event_type, summary)
      WHERE NOT EXISTS (
        SELECT 1 FROM session_events ev
        WHERE ev.session_id = seed.session_id AND ev.event_type = seed.event_type AND ev.summary = seed.summary
      )
    `);
    });
  } finally {
    await seedClient.end().catch(() => undefined);
  }
}
