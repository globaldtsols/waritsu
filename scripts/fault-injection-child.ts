// Issue #11 障害注入用の子プロセスエントリ: ワーカー処理を1回だけ実行する。
// 親は AGENTSTACK_WORKER_TEST_HANG_* でトランザクション中にハングさせた状態で SIGKILL し、
// ロールバックと再処理の exactly-once を検証する。
import { ensureDatabase, pool } from '../src/server/db';
import { processOne } from '../worker/process';

async function main() {
  await ensureDatabase();
  await processOne();
  await pool.end();
}

main().catch((error: unknown) => {
  console.error('fault-injection child failed', error);
  process.exitCode = 1;
});
