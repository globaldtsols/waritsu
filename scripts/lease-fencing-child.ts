// Issue #36 Tier0 lease fencing drill の子プロセス。
// 親（scripts/lease-fencing-check.ts）は env でフック（ハング点）とモードを与える:
//   LEASE_CHILD_SINGLE=1   … strataTick を 1 度だけ走らせて結果を出力し終了
//   （既定）                … strataTick が turn を 1 つ完了するまでループ
// ハック自体は worker 側のテストフック（AGENTSTACK_STRATA_TEST_*）で行うため、
// ここでは「起動して回す」だけを担当する。
process.env.AGENTSTACK_STRATA_DRIVER_MAIN = 'false';

async function main() {
  const { ensureDatabase } = await import('../src/server/db');
  await ensureDatabase();
  const { strataTick } = await import('../worker/strata-runtime');
  if (process.env.LEASE_CHILD_SINGLE === '1') {
    const worked = await strataTick();
    console.log(`lease-child: tick=${worked}`);
  } else {
    for (let i = 0; i < 500; i += 1) {
      if (await strataTick()) {
        console.log('lease-child: turn completed');
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

async function shutdownDb(): Promise<void> {
  const db = await import('../src/server/db') as unknown as { workerPool?: { end(): Promise<void> }; pool: { end(): Promise<void> } };
  await (db.workerPool ?? db.pool).end().catch(() => undefined);
}

// 失敗経路でも pool を閉じて確実に終了させる（親の exit レースで exitCode が
// undefined になると drill が偽の失敗/ハングになる）。
main()
  .then(shutdownDb)
  .catch(async (error: unknown) => {
    console.error('lease-child: failed', error);
    await shutdownDb();
    process.exitCode = 1;
  });
