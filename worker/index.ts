import { createServer } from 'node:http';
import { ensureDatabase, pool } from '../src/server/db';
import { enforceUsageLimits, processOne } from './process';

async function main() {
  await ensureDatabase();
  const healthServer = createServer((request, response) => {
    if (request.url !== '/health') {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"running":true,"mode":"mock"}');
  });
  healthServer.listen(Number(process.env.WORKER_HEALTH_PORT ?? 3101), '127.0.0.1');
  console.log('Mock outbox worker is running');
  let running = true;
  process.on('SIGINT', () => { running = false; });
  process.on('SIGTERM', () => { running = false; });

  while (running) {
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
