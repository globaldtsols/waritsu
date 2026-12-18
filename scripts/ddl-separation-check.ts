import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';

// Issue #159(c): DDL（migration）接続と runtime 接続の分離検証スクリプト。
// - migration は DATABASE_URL_DDL（DDL role）で実行され、runtime プールは
//   DATABASE_URL（DML のみ権限の role）を使う。
// - runtime 接続からの DDL（CREATE/ALTER/DROP TABLE）は SQLSTATE 42501 で拒否される。
// - runtime 接続からの DML（SELECT/INSERT/UPDATE/DELETE）は可能。
// - DATABASE_URL_DDL 未設定時は DATABASE_URL にフォールバックする（後方互換・子プロセスで検証）。
// 要件: DATABASE_URL は superuser または CREATEDB+CREATEROLE を持つ role
// （使い捨ての role / データベースを作成して検証するため）。
// 実行: DATABASE_URL=postgresql://... node --import tsx scripts/ddl-separation-check.ts
const MIGRATION_COUNT = 19; // db.ts の migrations 配列（001〜019）と一致させる。

const pid = process.pid;
const ownerRole = `agentstack_ddl_owner_${pid}`;
const runtimeRole = `agentstack_ddl_runtime_${pid}`;
const mainDb = `agentstack_ddl_sep_${pid}`;
const fallbackDb = `agentstack_ddl_sep_fb_${pid}`;

async function main() {
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required');
  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = '/postgres';
  const maintenance = new Client({ connectionString: adminUrl.toString() });
  await maintenance.connect();

  // 検証用 role / データベースの名前が前回失敗runに汚染されていないよう事前cleanup。
  await dropScratch(maintenance);

  const me = await maintenance.query(
    'SELECT rolsuper, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = current_user',
  );
  const privs = me.rows[0] as { rolsuper: boolean; rolcreatedb: boolean; rolcreaterole: boolean };
  if (!privs || (!privs.rolsuper && !(privs.rolcreatedb && privs.rolcreaterole))) {
    throw new Error('DATABASE_URL role must be superuser or have CREATEDB+CREATEROLE for this check');
  }

  const ownerPassword = randomBytes(16).toString('hex');
  const runtimePassword = randomBytes(16).toString('hex');
  await maintenance.query(
    `CREATE ROLE "${ownerRole}" LOGIN PASSWORD '${ownerPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE`,
  );
  await maintenance.query(
    `CREATE ROLE "${runtimeRole}" LOGIN PASSWORD '${runtimePassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE`,
  );
  await maintenance.query(`CREATE DATABASE "${mainDb}" OWNER "${ownerRole}"`);
  await maintenance.query(`CREATE DATABASE "${fallbackDb}" OWNER "${ownerRole}"`);
  await maintenance.query(`GRANT CONNECT ON DATABASE "${mainDb}" TO "${runtimeRole}"`);
  await maintenance.query(`GRANT CONNECT ON DATABASE "${fallbackDb}" TO "${runtimeRole}"`);

  // 各 DB へ superuser で接続し、schema 権限と「owner が作成した object への
  // runtime の DML 権限（default privileges）」を設定する。
  // PUBLIC への CREATE 付与は PG15 で撤廃されているため、public schema の
  // 権限はバージョンに依らず明示的に与える。
  for (const dbName of [mainDb, fallbackDb]) {
    const url = new URL(sourceUrl);
    url.pathname = `/${dbName}`;
    const dbConn = new Client({ connectionString: url.toString() });
    await dbConn.connect();
    try {
      await dbConn.query(`GRANT ALL ON SCHEMA public TO "${ownerRole}"`);
      await dbConn.query(`GRANT USAGE ON SCHEMA public TO "${runtimeRole}"`);
      await dbConn.query(`ALTER DEFAULT PRIVILEGES FOR ROLE "${ownerRole}" GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "${runtimeRole}"`);
      await dbConn.query(`ALTER DEFAULT PRIVILEGES FOR ROLE "${ownerRole}" GRANT USAGE, SELECT ON SEQUENCES TO "${runtimeRole}"`);
    } finally {
      await dbConn.end();
    }
  }

  const ownerUrl = new URL(sourceUrl);
  ownerUrl.pathname = `/${mainDb}`;
  ownerUrl.username = ownerRole;
  ownerUrl.password = ownerPassword;
  const runtimeUrl = new URL(sourceUrl);
  runtimeUrl.pathname = `/${mainDb}`;
  runtimeUrl.username = runtimeRole;
  runtimeUrl.password = runtimePassword;

  // ---------- S1: 分離接続で ensureDatabase（migration=DDL role / runtime=DML role） ----------
  // runtime role には public schema の CREATE 権限がないため、migration が
  // DATABASE_URL で実行されていたら 42501 で失敗する。成功自体が分離の証拠。
  process.env.DATABASE_URL = runtimeUrl.toString();
  process.env.DATABASE_URL_DDL = ownerUrl.toString();
  const { ensureDatabase, pool, query, workerQuery } = await import('../src/server/db');
  try {
    await ensureDatabase();

    // runtime プール（DATABASE_URL）から migration 成果物を参照できる。
    const applied = await query<{ count: number }>('SELECT COUNT(*)::int AS count FROM schema_migrations');
    assert.equal(applied.rows[0].count, MIGRATION_COUNT, 'all migrations must be applied via DATABASE_URL_DDL');
    // テーブルの所有者が DDL role であることで、DDL が DATABASE_URL_DDL 接続で
    // 実行されたことを直接確認する（runtime role が実行していたら所有者が異なる）。
    const ownerCheck = await query<{ owner: string }>(
      `SELECT pg_get_userbyid(c.relowner) AS owner
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = 'schema_migrations'`,
    );
    assert.equal(ownerCheck.rows[0].owner, ownerRole, 'schema_migrations must be owned by the DDL role');

    // ---------- S2: runtime 接続（API プール・worker プール）からの DDL は 42501 ----------
    const ddlProbes = [
      'CREATE TABLE agentstack_ddl_should_not_exist (id integer)',
      'ALTER TABLE mock_tickets ADD COLUMN ddl_probe integer',
      'DROP TABLE mock_tickets',
    ];
    for (const ddl of ddlProbes) {
      await assert.rejects(
        () => query(ddl),
        (error: unknown) => (error as { code?: string }).code === '42501',
        `runtime pool must not execute DDL: ${ddl}`,
      );
      await assert.rejects(
        () => workerQuery(ddl),
        (error: unknown) => (error as { code?: string }).code === '42501',
        `worker pool must not execute DDL: ${ddl}`,
      );
    }
    // DROP TABLE が拒否された後もテーブルは存在する。
    const survives = await query<{ regclass: string | null }>("SELECT to_regclass('mock_tickets') AS regclass");
    assert.ok(survives.rows[0].regclass, 'mock_tickets must survive rejected DROP TABLE');
    // 拒否された CREATE による table は存在しない。
    const absent = await query<{ regclass: string | null }>("SELECT to_regclass('agentstack_ddl_should_not_exist') AS regclass");
    assert.equal(absent.rows[0].regclass, null, 'rejected CREATE TABLE must not leave a table behind');

    // ---------- S3: runtime 接続からの DML は可能（role 分離してもアプリが壊れない） ----------
    await query("INSERT INTO mock_tickets (ticket_id, status, comment) VALUES ('DDL-SEP-1', 'open', 'runtime DML probe')");
    await query("UPDATE mock_tickets SET comment = 'runtime DML probe updated' WHERE ticket_id = 'DDL-SEP-1'");
    const selected = await query<{ status: string; comment: string }>("SELECT status, comment FROM mock_tickets WHERE ticket_id = 'DDL-SEP-1'");
    assert.equal(selected.rows[0].comment, 'runtime DML probe updated', 'runtime role must be able to UPDATE seeded rows');
    assert.equal(selected.rows[0].status, 'open');
    await query("DELETE FROM mock_tickets WHERE ticket_id = 'DDL-SEP-1'");

    // ---------- S4: DATABASE_URL_DDL 未設定 → DATABASE_URL フォールバック（後方互換） ----------
    // 単一 role（DDL+DML 可能）で別 DB に対し子プロセスが ensureDatabase を実行できる。
    // 既存の単一 URL 構成（ローカル開発・既存 check スクリプト）が壊れないことの証明。
    const fallbackUrl = new URL(sourceUrl);
    fallbackUrl.pathname = `/${fallbackDb}`;
    fallbackUrl.username = ownerRole;
    fallbackUrl.password = ownerPassword;
    const childEnv: NodeJS.ProcessEnv = { ...process.env, DDL_SEPARATION_CHILD: '1', DATABASE_URL: fallbackUrl.toString() };
    delete childEnv.DATABASE_URL_DDL;
    let childStderr = '';
    const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/ddl-separation-check.ts'], { env: childEnv });
    child.stderr.on('data', (chunk: Buffer) => { childStderr += chunk.toString(); });
    const childExit = await new Promise<number>((resolve) => child.on('exit', (code) => resolve(code ?? 1)));
    assert.equal(childExit, 0, `fallback child must apply migrations via DATABASE_URL (stderr: ${childStderr})`);

    const fallbackCheck = new Client({ connectionString: fallbackUrl.toString() });
    await fallbackCheck.connect();
    try {
      const fallbackApplied = await fallbackCheck.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM schema_migrations');
      assert.equal(fallbackApplied.rows[0].count, MIGRATION_COUNT, 'fallback (single URL) must apply all migrations');
    } finally {
      await fallbackCheck.end();
    }

    console.log('DDL separation checks passed (S1-S4): migrations run through DATABASE_URL_DDL while the runtime pools stay on DATABASE_URL, runtime DDL (CREATE/ALTER/DROP) fails closed with 42501 on both API and worker pools, runtime DML keeps working, and an unset DATABASE_URL_DDL falls back to DATABASE_URL (Issue #159(c)).');
  } finally {
    await pool.end().catch(() => undefined);
    await dropScratch(maintenance);
    await maintenance.end();
  }
}

async function dropScratch(maintenance: Client) {
  for (const dbName of [mainDb, fallbackDb]) {
    await maintenance.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`).catch(() => undefined);
  }
  await maintenance.query(`DROP ROLE IF EXISTS "${ownerRole}"`).catch(() => undefined);
  await maintenance.query(`DROP ROLE IF EXISTS "${runtimeRole}"`).catch(() => undefined);
}

// 子プロセスモード: DATABASE_URL_DDL 未設定 → DATABASE_URL フォールバックの検証。
// 親は DATABASE_URL に単一 role（DDL+DML 可能）を設定し、DATABASE_URL_DDL は渡さない。
async function run() {
  if (process.env.DDL_SEPARATION_CHILD === '1') {
    const { ensureDatabase, pool } = await import('../src/server/db');
    await ensureDatabase();
    await pool.end();
    console.log('ddl-separation child: migrations applied via DATABASE_URL fallback (DATABASE_URL_DDL unset)');
    return;
  }
  await main();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});