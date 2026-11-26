import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

async function main() {
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required');
  const databaseName = `agentstack_interaction_${process.pid}`;
  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = '/postgres';
  const testUrl = new URL(sourceUrl);
  testUrl.pathname = `/${databaseName}`;
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  await admin.end();
  process.env.DATABASE_URL = testUrl.toString();

  const { pool, query } = await import('../src/server/db');
  try {
    await run(query);
    console.log('Interaction checks passed: concurrent single-writer answers/decisions, stale version 409, idempotent replay, key reuse conflict, kind separation.');
  } finally {
    await pool.end();
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await cleanup.end();
  }
}

async function run(query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[] }>) {
  const answer = (await import('../src/app/api/v1/interactions/[id]/answers/route')).POST;
  const decide = (await import('../src/app/api/v1/interactions/[id]/decisions/route')).POST;
  const one = async (text: string, values?: unknown[]) => (await query(text, values)).rows[0];

  async function call(handler: (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>,
    id: string, body: object, key = randomUUID()) {
    const request = new Request('http://localhost/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    const response = await handler(request, { params: Promise.resolve({ id }) });
    return { status: response.status, body: await response.json() };
  }

  // 応答の同時送信: サーバー側で正確に 1 組だけ受け付けられ、敗者は 503 ではなく 409 を返す。
  const winnerKey = randomUUID();
  const [first, second] = await Promise.all([
    call(answer, 'request-question', { expectedVersion: 1, answer: '更新日時が新しい順' }, winnerKey),
    call(answer, 'request-question', { expectedVersion: 1, answer: '優先度が高い順' }),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [202, 409], 'exactly one concurrent answer is accepted');
  const loser = first.status === 409 ? first : second;
  assert.equal(loser.body.error, 'Request changed; refresh before answering', 'the losing writer gets the stale-version message');
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM commands WHERE interaction_id = 'request-question'")).count, 1, 'only one answer command is queued');
  assert.equal((await one("SELECT state FROM interaction_requests WHERE id = 'request-question'")).state, 'responding');

  // 同一キー・同一ペイロードの再送はコマンドを増やさず 200 で再送扱い。
  const replay = await call(answer, 'request-question', { expectedVersion: 1, answer: '更新日時が新しい順' }, winnerKey);
  assert.equal(replay.status, 200, 'same-key same-payload retry is a replay');
  assert.equal(replay.body.replayed, true);
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM commands WHERE interaction_id = 'request-question'")).count, 1, 'the replay does not queue a second command');

  // 同一キー・別ペイロードは拒否される。
  const reused = await call(answer, 'request-question', { expectedVersion: 1, answer: '別の回答' }, winnerKey);
  assert.equal(reused.status, 409, 'reusing an idempotency key with another payload is rejected');
  assert.match(reused.body.error, /already used with another payload/);

  // 質問以外の要求への回答は wrongKind で 409（503 への誤マッピング防止）。
  assert.equal((await call(answer, 'request-permission', { expectedVersion: 1, answer: '許可する' })).status, 409, 'approval requests reject plain answers');

  // 承認判断の同時送信も 1 組だけ成功し、敗者は 409。
  const [dFirst, dSecond] = await Promise.all([
    call(decide, 'request-budget', { expectedVersion: 1, decision: 'allow' }),
    call(decide, 'request-budget', { expectedVersion: 1, decision: 'deny' }),
  ]);
  assert.deepEqual([dFirst.status, dSecond.status].sort(), [202, 409], 'exactly one concurrent decision is accepted');
  const dLoser = dFirst.status === 409 ? dFirst : dSecond;
  assert.equal(dLoser.body.error, 'Request changed; refresh before deciding');
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM commands WHERE interaction_id = 'request-budget'")).count, 1, 'only one decision command is queued');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
