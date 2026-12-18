import { createServer } from 'node:http';
import { ensureDatabase, workerPool, workerQuery, withWorkerTransaction } from '../src/server/db';
import { killSwitchHalted } from '../src/server/kill-switch';
import { assertTestHooksAllowed, enabledHookNames, testHooksEnabled } from '../src/server/test-hooks';
import { audit } from '../src/server/api';
import { APPROVAL_TTL_SETTING_KEY, requireStoredApprovalTtlMinutes } from '../src/server/ttl-settings';
import { enforceBudgetLimits, enforceUsageLimits, processOne } from './process';

async function main() {
  // Issue #36 §9（B5）: テストフック env のゲート検証はどんな DB 処理より先（fail-closed）。
  assertTestHooksAllowed(process.env);
  await ensureDatabase();
  if (testHooksEnabled(process.env)) {
    // ゲート有効起動は監査にちょうど 1 行残す（本番誤起動の検知証跡）。
    await withWorkerTransaction(async (client) => {
      await audit(client, { id: 'mock-worker', role: 'system' }, 'test_hooks_enabled', 'mock-worker',
        { hooks: enabledHookNames(process.env) });
    });
  }
  // Issue #116: admin_settings の承認 TTL 破損行は起動時 fail-fast（#69・#81 の既存方針と
  // 整合: 破損行を黙ってフォールバックせず、起動時に顕在化させて起動前に気付けるようにする）。
  await withWorkerTransaction(async (client) => {
    const setting = await client.query('SELECT setting_value FROM admin_settings WHERE setting_key = $1', [APPROVAL_TTL_SETTING_KEY]);
    if (setting.rowCount) requireStoredApprovalTtlMinutes(String(setting.rows[0].setting_value));
  });
  const healthServer = createServer(async (request, response) => {
    // Issue #159(f): liveness と停止状態監視を分離（ACA は exec probe 非対応のため）。
    // /health/live はプロセス存活のみを示し、kill switch や DB に依存せず常に 200。
    // liveness probe（再起動判定）はこちらを使い、停止状態の監視は /health（503）を使う。
    if (request.url === '/health/live') {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"live"}');
      return;
    }
    if (request.url !== '/health') {
      response.writeHead(404).end();
      return;
    }
    // Issue #159(b): 停止状態は共有ストレージ（env OR DB フラグ）で評価する。
    const killed = await killSwitchHalted(workerQuery);
    // EE R5 minor: driver /health と対称に、kill switch 発動中は 503 を返す
    // （ステータスだけで監視できる降级状態）。body の killSwitch フィールドも据え置き。
    response.writeHead(killed ? 503 : 200, { 'Content-Type': 'application/json' })
      .end(`{"running":${killed ? '"claiming_halted"' : 'true'},"killSwitch":${killed},"mode":"mock"}`);
  });
  // Issue #159(f): 待ち受けアドレスを env で上書き可能にする（デフォルトは従来どおり
  // 127.0.0.1 のみ）。コンテナ内外の probe 到達性要件に合わせ 0.0.0.0 等へ切り替えられる。
  healthServer.listen(Number(process.env.WORKER_HEALTH_PORT ?? 3101), process.env.AGENTSTACK_HEALTH_BIND_ADDRESS ?? '127.0.0.1');
  console.log('Mock outbox worker is running');
  let running = true;
  let wasKilled = false;
  process.on('SIGINT', () => { running = false; });
  process.on('SIGTERM', () => { running = false; });

  while (running) {
    // PH10/G3 kill switch: claim を止めて自動進行のみ停止。保留コマンドは
    // ワーカー再起動後そのまま再開できる（ロールバック手順書参照）。
    // Issue #159(b): 実行前の停止判定を共有ストレージ（env OR DB フラグ）で行う。
    if (await killSwitchHalted(workerQuery)) {
      if (!wasKilled) console.log('Kill switch active: claiming halted');
      wasKilled = true;
      await new Promise((resolve) => setTimeout(resolve, 1000));
      continue;
    }
    if (wasKilled) { console.log('Kill switch released: resuming claim'); wasKilled = false; }
    try {
      const worked = await processOne();
      await enforceUsageLimits();
      await enforceBudgetLimits();
      if (!worked) await new Promise((resolve) => setTimeout(resolve, 500));
    } catch (error) {
      // EE R4: workerPool の lock_timeout(55P03)/statement_timeout(57014) らの一時的 DB 失敗や
      // Postgres 再起動でループを手放さない（この repo にはワーカーの再起動機構がない）。
      // 恒久障害ならログに繰り返しの残る限り supervisor が止める判断は人間が行う。
      console.error('worker iteration failed', error);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  await new Promise<void>((resolve, reject) => {
    healthServer.close((error) => error ? reject(error) : resolve());
  });
  await workerPool.end();
}

main().catch(async (error: unknown) => {
  console.error('Mock outbox worker stopped', error);
  await workerPool.end();
  process.exitCode = 1;
});
