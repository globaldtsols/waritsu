import { createServer } from 'node:http';
import { ensureDatabase, pool } from '../src/server/db';
import { killSwitchActive } from '../src/server/kill-switch';
import { enforceUsageLimits, processOne } from './process';

async function main() {
  await ensureDatabase();
  const healthServer = createServer((request, response) => {
    if (request.url !== '/health') {
      response.writeHead(404).end();
      return;
    }
    const killed = killSwitchActive();
    response.writeHead(200, { 'Content-Type': 'application/json' })
      .end(`{"running":${killed ? '"claiming_halted"' : 'true'},"killSwitch":${killed},"mode":"mock"}`);
  });
  healthServer.listen(Number(process.env.WORKER_HEALTH_PORT ?? 3101), '127.0.0.1');
  console.log('Mock outbox worker is running');
  let running = true;
  let wasKilled = false;
  process.on('SIGINT', () => { running = false; });
  process.on('SIGTERM', () => { running = false; });

  while (running) {
    // PH10/G3 kill switch: claim を止めて自動進行のみ停止。保留コマンドは
    // ワーカー再起動後そのまま再開できる（ロールバック手順書参照）。
    if (killSwitchActive()) {
      if (!wasKilled) console.log('Kill switch active: claiming halted');
      wasKilled = true;
      await new Promise((resolve) => setTimeout(resolve, 1000));
      continue;
    }
    if (wasKilled) { console.log('Kill switch released: resuming claim'); wasKilled = false; }
    const worked = await processOne();
    await enforceUsageLimits();
    if (!worked) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  await new Promise<void>((resolve, reject) => {
    healthServer.close((error) => error ? reject(error) : resolve());
  });
  await pool.end();
}

main().catch(async (error: unknown) => {
  console.error('Mock outbox worker stopped', error);
  await pool.end();
  process.exitCode = 1;
});
