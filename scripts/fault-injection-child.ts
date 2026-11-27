// Issue #11 障害注入用の子プロセスエントリ: ワーカー処理を1回だけ実行する。
// 親は AGENTSTACK_WORKER_TEST_HANG_* でトランザクション中にハングさせた状態で SIGKILL し、
// ロールバックと再処理の exactly-once を検証する。
// CI ではコールドスタートで初期 claim が一瞬空振りすることがある（#41 で 1 回フラつき）ため、
// 「1件処理できるまで再試行」する。ハング環境ではトランザクション内でハングし、
// 親の SIGKILL でロールバックされるため処理回数の意味は変わらない。
import { ensureDatabase, pool } from '../src/server/db';
import { processOne } from '../worker/process';

async function main() {
  await ensureDatabase();
  for (;;) {
    if (await processOne()) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await pool.end();
}

main().catch((error: unknown) => {
  console.error('fault-injection child failed', error);
  process.exitCode = 1;
});
