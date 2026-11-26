import assert from 'node:assert/strict';
import { Client } from 'pg';

async function main() {
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required');
  const databaseName = `agentstack_events_${process.pid}`;
  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = '/postgres';
  const testUrl = new URL(sourceUrl);
  testUrl.pathname = `/${databaseName}`;
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  await admin.end();
  process.env.DATABASE_URL = testUrl.toString();

  const { pool, query, ensureDatabase } = await import('../src/server/db');
  try {
    await ensureDatabase();
    await run(query);
    console.log('Event stream checks passed: headerless connect starts after the newest event, valid cursor catches up, empty/invalid headers also start from the newest.');
  } finally {
    await pool.end();
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await cleanup.end();
  }
}

async function run(query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[] }>) {
  const { GET } = await import('../src/app/api/v1/events/route');
  const one = async (text: string, values?: unknown[]) => (await query(text, values)).rows[0];

  const minId = Number((await one('SELECT MIN(id)::text AS v FROM session_events')).v);
  assert.ok(minId > 0, 'the seeded database has history events');

  async function insertEvent(tag: string): Promise<number> {
    const row = await one(
      "INSERT INTO session_events (session_id, event_type, summary) VALUES ('session-engineer', 'check_event', $1) RETURNING id::text AS v",
      [tag],
    );
    return Number(row.v);
  }

  async function firstFrame(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
    const decoder = new TextDecoder();
    let text = '';
    while (!text.includes('id: ')) {
      const { value, done } = await reader.read();
      if (done) throw new Error('stream ended before any event frame');
      text += decoder.decode(value, { stream: true });
    }
    return text;
  }

  async function connect(header?: string): Promise<ReadableStreamDefaultReader<Uint8Array>> {
    const headers: Record<string, string> = {};
    if (header !== undefined) headers['Last-Event-ID'] = header;
    const response = await GET(new Request('http://localhost/api/v1/events', { headers }));
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-type')?.startsWith('text/event-stream'));
    if (!response.body) throw new Error('event stream has no body');
    return response.body.getReader();
  }

  // ヘッダー無し（初回接続）: 最新の後ろから開始し、シード済みの全履歴を再再生しない。
  const newestAtConnect = Number((await one('SELECT COALESCE(MAX(id), 0)::text AS v FROM session_events')).v);
  let first = 0;
  {
    const reader = await connect();
    first = await insertEvent('check-no-header');
    assert.ok(first > newestAtConnect);
    const frame = await firstFrame(reader);
    assert.ok(frame.includes(`id: ${first}\n`), `the headerless connect should start after ${newestAtConnect}, got: ${frame}`);
    assert.ok(!frame.includes(`id: ${minId}\n`), 'the headerless connect must not replay history');
    await reader.cancel();
  }

  // 有効なカーソル: その位置から追う（ヘッダーが正しく効いていることの確認）。
  {
    const reader = await connect(String(first));
    const next = await insertEvent('check-cursor');
    const frame = await firstFrame(reader);
    assert.ok(frame.includes(`id: ${next}\n`), `connect with cursor ${first} should send ${next} first, got: ${frame}`);
    await reader.cancel();
  }

  // カーソル 0 は過去全件の追追上（ヘッダーがある場合の仕様）を唯一のイベントから確認する。
  {
    const reader = await connect('0');
    const frame = await firstFrame(reader);
    assert.ok(frame.includes(`id: ${minId}\n`), `connect with cursor 0 should replay from ${minId}, got: ${frame}`);
    await reader.cancel();
  }

  // 不正値・空のヘッダーは最新開始にフォールバックする（全履歴再生バグの再発防止）。
  for (const [header, tag] of [['not-a-number', 'check-invalid-header'], ['', 'check-empty-header']] as const) {
    const latest = Number((await one('SELECT COALESCE(MAX(id), 0)::text AS v FROM session_events')).v);
    const reader = await connect(header);
    const event = await insertEvent(tag);
    assert.ok(event > latest);
    const frame = await firstFrame(reader);
    assert.ok(frame.includes(`id: ${event}\n`), `header "${header}" should start at the newest event ${event}, got: ${frame}`);
    assert.ok(!frame.includes(`id: ${minId}\n`), `header "${header}" must not replay history`);
    await reader.cancel();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
