import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { Client } from 'pg';

async function main() {
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required for E2E tests');
  const testDatabaseName = `workstack_e2e_${process.pid}`;
  const testUrl = new URL(sourceUrl);
  testUrl.pathname = `/${testDatabaseName}`;
  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = '/postgres';

  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${testDatabaseName}"`);
  } finally {
    await admin.end();
  }

  let exitCode = 1;
  try {
    const cli = join(process.cwd(), 'node_modules/@playwright/test/cli.js');
    exitCode = await new Promise<number>((resolve, reject) => {
      const child = spawn(process.execPath, [cli, 'test'], {
        stdio: 'inherit',
        env: {
          ...process.env,
          E2E_DATABASE_URL: testUrl.toString(),
        },
      });
      child.once('error', reject);
      child.once('exit', (code, signal) => resolve(code ?? (signal === 'SIGINT' ? 130 : 1)));
    });
  } finally {
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    try {
      await cleanup.query(`DROP DATABASE IF EXISTS "${testDatabaseName}" WITH (FORCE)`);
    } finally {
      await cleanup.end();
    }
  }
  process.exitCode = exitCode;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
