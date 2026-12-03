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
    await run(query, testUrl.toString());
    console.log('Interaction checks passed: concurrent single-writer answers/decisions, stale version 409, idempotent replay, key reuse conflict, shared-key cross-request collision, unique violation 409 mapping, kind separation.');
  } finally {
    await pool.end();
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await cleanup.end();
  }
}

async function run(query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[] }>, connectionString: string) {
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
  // 勝者は advisory lock の取得順に依存し非決定であるため、以降の再送・キー再利用は
  // レース後に実際に受け付けられた (202) 側のキー・ペイロードを導出して使う。
  const firstKey = randomUUID();
  const racerKey = randomUUID();
  const answerLatest = '更新日時が新しい順';
  const answerPriority = '優先度が高い順';
  const [first, second] = await Promise.all([
    call(answer, 'request-question', { expectedVersion: 1, answer: answerLatest }, firstKey),
    call(answer, 'request-question', { expectedVersion: 1, answer: answerPriority }, racerKey),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [202, 409], 'exactly one concurrent answer is accepted');
  const loser = first.status === 409 ? first : second;
  assert.equal(loser.body.error, 'Request changed; refresh before answering', 'the losing writer gets the stale-version message');
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM commands WHERE interaction_id = 'request-question'")).count, 1, 'only one answer command is queued');
  assert.equal((await one("SELECT state FROM interaction_requests WHERE id = 'request-question'")).state, 'responding');

  const [acceptedKey, acceptedAnswer] = first.status === 202
    ? [firstKey, answerLatest]
    : [racerKey, answerPriority];
  // 同一キー・同一ペイロードの再送はコマンドを増やさず 200 で再送扱い。
  const replay = await call(answer, 'request-question', { expectedVersion: 1, answer: acceptedAnswer }, acceptedKey);
  assert.equal(replay.status, 200, 'same-key same-payload retry is a replay');
  assert.equal(replay.body.replayed, true);
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM commands WHERE interaction_id = 'request-question'")).count, 1, 'the replay does not queue a second command');

  // 同一キー・別ペイロードは拒否される。
  const reused = await call(answer, 'request-question', { expectedVersion: 1, answer: '別の回答' }, acceptedKey);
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

  // 同一キーを「別要求」へ同時送信する。advisory lock のキーは session_id なので
  // 両者は直列化せず、commands の一意制約 (actor_id, idempotency_key) に当たり得る。
  // 败者は 503・Postgres 生メッセージではなく 409 で返さなければならない。
  await query(`
    INSERT INTO interaction_requests (id, session_id, kind, title, prompt, options, state, version, expires_at)
    VALUES
      ('request-cross-a', 'session-pdm', 'question', '枠Aの確認', 'A側です。', '[]'::jsonb, 'open', 1, NOW() + INTERVAL '1 day'),
      ('request-cross-b', 'session-manual', 'question', '枠Bの確認', 'B側です。', '[]'::jsonb, 'open', 1, NOW() + INTERVAL '1 day'),
      ('request-cross-c', 'session-pm', 'question', '枠Cの確認', 'C側です。', '[]'::jsonb, 'open', 1, NOW() + INTERVAL '1 day')
  `);
  const sharedKey = randomUUID();
  const [crossA, crossB] = await Promise.all([
    call(answer, 'request-cross-a', { expectedVersion: 1, answer: 'キー共有A' }, sharedKey),
    call(answer, 'request-cross-b', { expectedVersion: 1, answer: 'キー共有B' }, sharedKey),
  ]);
  assert.deepEqual([crossA.status, crossB.status].sort(), [202, 409], 'a key shared across two requests is accepted exactly once');
  const crossLoser = crossA.status === 409 ? crossA : crossB;
  // コミット順序により「排他ロック待ちの一意制約衝突」と「冪等キー既存」のいずれかになるが、
  // どちらも 409 でなければならない（楽観的CASの stale 文案であってはならない）。
  assert.match(crossLoser.body.error, /Conflicting concurrent request|already used with another payload/, 'the shared-key loser gets a conflict 409');
  assert.doesNotMatch(crossLoser.body.error, /Request changed; refresh before answering/, 'the shared-key loser is not the stale-version path');
  assert.doesNotMatch(crossLoser.body.error, /duplicate key value violates unique constraint|please repeat/, 'no raw Postgres message leaks to the client');
  assert.equal(
    (await one("SELECT COUNT(*)::int AS count FROM commands WHERE interaction_id IN ('request-cross-a', 'request-cross-b')")).count,
    1,
    'the shared key queues exactly one command across both requests',
  );

  // 一意制約衝突を決定的に発生させて、503 ではなく 409 に写像されることを検証する。
  // 別コネクションで同一キーの commands を未コミットで差し込み、ルートの INSERT を
  // 待たせてからコミットするため、ルートの prior 参照は衝突行を見られない。
  const holder = new Client({ connectionString });
  await holder.connect();
  const collisionKey = randomUUID();
  try {
    await holder.query('BEGIN');
    await holder.query(
      `INSERT INTO commands (id, session_id, command_type, payload, payload_hash, idempotency_key, actor_id, state)
       VALUES ($1, 'session-executive', 'answer_question', '{}'::jsonb, 'holder', $2, 'local-developer', 'pending')`,
      [randomUUID(), collisionKey],
    );
    const blocked = call(answer, 'request-cross-c', { expectedVersion: 1, answer: '衝突する回答' }, collisionKey);
    await waitForBlockedCommandInsert(query);
    await holder.query('COMMIT');
    const blockedResult = await blocked;
    assert.equal(blockedResult.status, 409, 'a unique constraint violation maps to 409, not 503');
    assert.equal(blockedResult.body.error, 'Conflicting concurrent request', 'the unique violation returns the mapped message');
    assert.equal((await one("SELECT COUNT(*)::int AS count FROM commands WHERE interaction_id = 'request-cross-c'")).count, 0, 'the rejected request queued no command');
    assert.equal((await one("SELECT state FROM interaction_requests WHERE id = 'request-cross-c'")).state, 'open', 'the rejected request stays open for retry');
  } finally {
    await holder.query('ROLLBACK').catch(() => {});
    await holder.end();
  }
}

async function waitForBlockedCommandInsert(query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[] }>) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const waiting = await query(
      `SELECT pid FROM pg_stat_activity
       WHERE datname = current_database() AND pid <> pg_backend_pid() AND state = 'active'
         AND query LIKE '%INSERT INTO commands%'`,
    );
    if (waiting.rows.length) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('the route INSERT never reached the unique constraint wait');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
