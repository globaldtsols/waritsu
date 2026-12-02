// Issue #11（PH7）: ワーカー強制停止・lease/fencing の障害注入検証。
// 1) claim 後のトランザクション中で SIGKILL → 全面ロールバック・予約維持・自動再送なし・再処理は exactly-once
// 2) Tool 副作用適用後・commit 前の SIGKILL → 副作用ごとロールバック（二重適用なし）
// 3) 二重ワーカー起動 → FOR UPDATE SKIP LOCKED + advisory lock により各コマンド exactly-once
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;

async function main() {
  // §9: ワーカーのフォールト注入 hook は test hook ゲート制（test 専用 DB で実行）。
  process.env.AGENTSTACK_ENABLE_TEST_HOOKS = '1';
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required');
  const databaseName = `agentstack_fault_${process.pid}`;
  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = '/postgres';
  const testUrl = new URL(sourceUrl);
  testUrl.pathname = `/${databaseName}`;
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  await admin.end();
  process.env.DATABASE_URL = testUrl.toString();

  const children: ChildProcess[] = [];
  const { ensureDatabase, pool, query } = await import('../src/server/db');
  try {
    await ensureDatabase();
    await run(query, testUrl.toString(), children);
    console.log('Fault injection checks passed: SIGKILL during claim rolls back fully and keeps the reservation, SIGKILL after tool application removes the side effect, reprocessing is exactly-once, and two workers never double-process a command.');
  } finally {
    for (const child of children) child.kill('SIGKILL');
    await pool.end();
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await cleanup.end();
  }
}

async function run(query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[] }>, testUrl: string, children: ChildProcess[]) {
  const { processOne } = await import('../worker/process');
  const routes = {
    executive: (await import('../src/app/api/v1/executive/messages/route')).POST,
    versions: (await import('../src/app/api/v1/artifacts/[id]/versions/route')).POST,
    decide: (await import('../src/app/api/v1/artifact-versions/[id]/decisions/route')).POST,
    derive: (await import('../src/app/api/v1/artifact-versions/[id]/derive/route')).POST,
    start: (await import('../src/app/api/v1/tasks/[id]/start/route')).POST,
    complete: (await import('../src/app/api/v1/sessions/[id]/complete/route')).POST,
    toolCalls: (await import('../src/app/api/v1/sessions/[id]/tool-calls/route')).POST,
    answer: (await import('../src/app/api/v1/interactions/[id]/answers/route')).POST,
    interactionDecision: (await import('../src/app/api/v1/interactions/[id]/decisions/route')).POST,
  };

  async function call(handler: Handler, id: string, body: object, key = randomUUID()) {
    const request = new Request('http://localhost/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    const response = await handler(request, { params: Promise.resolve({ id }) });
    return { status: response.status, body: await response.json() };
  }
  async function drain() {
    while (await processOne()) { /* process all pending mock commands */ }
  }
  const one = async (text: string, values?: unknown[]) => (await query(text, values)).rows[0];

  function spawnChild(env: Record<string, string>) {
    const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/fault-injection-child.ts'], {
      env: { ...process.env, DATABASE_URL: testUrl, ...env },
      stdio: 'ignore',
    });
    children.push(child);
    const exited = new Promise<number | null>((resolve) => child.on('exit', resolve));
    return { child, exited };
  }

  // outbox 行がトランザクション内でロック（＝ワーカーが claim 済み）になるまで待つ。
  // CI のコールドスタート（子プロセスの tsx 起動＋pg 接続）で遅くなることがあるため
  // 20s → 40s（#41 のフラつき対応。正常時は数秒で claim される）。
  async function waitForClaim(commandId: string, timeoutMs = 40000) {
    const checker = new Client({ connectionString: testUrl });
    await checker.connect();
    try {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        try {
          await checker.query('BEGIN');
          await checker.query('SELECT id FROM outbox WHERE command_id = $1 FOR UPDATE NOWAIT', [commandId]);
          await checker.query('COMMIT');
        } catch (error: any) {
          await checker.query('ROLLBACK').catch(() => undefined);
          if (error.code === '55P03' || error.code === '40P01') return;
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`worker did not claim command ${commandId} within ${timeoutMs}ms`);
    } finally {
      await checker.end().catch(() => undefined);
    }
  }

  async function waitExit(exited: Promise<number | null>, timeoutMs = 10000) {
    const code = await Promise.race([exited, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('child did not exit')), timeoutMs))]);
    return code;
  }

  // ===== 1. claim 直後（セッション更新前）の SIGKILL =====
  const question = await one("SELECT id, version FROM interaction_requests WHERE id = 'request-question'");
  const answerCommandId = (await call(routes.answer, question.id, { expectedVersion: Number(question.version), answer: '更新日時が新しい順' })).body.commandId as string;
  assert.equal((await one('SELECT state FROM interaction_requests WHERE id = $1', [question.id])).state, 'responding', 'answer route moves request to responding');
  const killer1 = spawnChild({ AGENTSTACK_WORKER_TEST_HANG_MS: '4000' });
  await waitForClaim(answerCommandId);
  killer1.child.kill('SIGKILL');
  await waitExit(killer1.exited);
  assert.equal((await one("SELECT status FROM outbox WHERE command_id = $1", [answerCommandId])).status, 'pending', 'killed worker leaves the outbox row pending');
  assert.equal((await one('SELECT state FROM interaction_requests WHERE id = $1', [question.id])).state, 'responding', 'interaction change rolled back with the transaction');
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-engineer'")).state, 'waiting_input', 'session update rolled back');
  assert.equal((await one("SELECT COUNT(*)::int AS c FROM audit_events WHERE action = 'mock_delivery_observed' AND target_id = $1", [answerCommandId])).c, 0, 'no audit written before commit');
  assert.equal((await one("SELECT COUNT(*)::int AS c FROM slot_reservations WHERE session_id = 'session-engineer' AND released_at IS NULL")).c, 1, 'reservation kept across worker kill');
  await drain();
  assert.equal((await one("SELECT status FROM outbox WHERE command_id = $1", [answerCommandId])).status, 'completed', 'pending command is processed after worker restart');
  assert.equal((await one("SELECT attempts FROM outbox WHERE command_id = $1", [answerCommandId])).attempts, 1, 'command processed exactly once after kill');
  assert.equal((await one('SELECT state FROM interaction_requests WHERE id = $1', [question.id])).state, 'resolved');
  assert.equal((await one("SELECT COUNT(*)::int AS c FROM session_events WHERE session_id = 'session-engineer' AND summary = 'モックセッションが回答を受信し、作業を再開'")).c, 1, 'no duplicated event after reprocessing');

  // セッションを完了させて実装枠（slot 4）を空ける（以後の実装 Task 開始用）。
  assert.equal((await call(routes.complete, 'session-engineer', {})).status, 202);
  await drain();

  // ===== 2. Tool 副作用適用後・commit 前の SIGKILL（二重適用防止） =====
  const draftKey = randomUUID();
  const draft = await call(routes.executive, '', { goal: '障害注入検証のための作業', constraints: 'デモデータのみ' }, draftKey);
  assert.equal(draft.status, 201);
  assert.equal((await call(routes.decide, draft.body.planVersionId, { decision: 'approve' })).status, 201);
  assert.equal((await call(routes.decide, draft.body.businessRequirementVersionId, { decision: 'approve' })).status, 201);
  const requirement = await call(routes.derive, draft.body.businessRequirementVersionId, { target: 'development_requirement' });
  assert.equal(requirement.status, 201);
  assert.equal((await call(routes.decide, requirement.body.versionId, { decision: 'approve' })).status, 201);
  const planned = await call(routes.derive, requirement.body.versionId, { target: 'tasks' });
  assert.equal(planned.status, 201);
  const [implementationId] = planned.body.taskIds as string[];
  const started = await call(routes.start, implementationId, {});
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const killSessionId = started.body.sessionId as string;
  await drain();
  const proposal = await call(routes.toolCalls, killSessionId, { toolName: 'mock_ticket_update', arguments: { ticketId: 'DEMO-102', status: 'in_progress', comment: 'kill-test' } });
  assert.equal(proposal.status, 201);
  const killToolCallId = proposal.body.toolCallId as string;
  const toolCommandId = (await call(routes.interactionDecision, proposal.body.interactionId, { expectedVersion: 1, decision: 'allow' })).body.commandId as string;
  const killer2 = spawnChild({ AGENTSTACK_WORKER_TEST_HANG_AFTER_APPLY_MS: '4000' });
  await waitForClaim(toolCommandId);
  killer2.child.kill('SIGKILL');
  await waitExit(killer2.exited);
  assert.equal((await one("SELECT status FROM mock_tickets WHERE ticket_id = 'DEMO-102'")).status, 'open', 'side effect rolled back together with the transaction');
  assert.equal((await one('SELECT COUNT(*)::int AS c FROM mock_ticket_applications WHERE tool_call_id = $1', [killToolCallId])).c, 0, 'application receipt rolled back');
  assert.equal((await one('SELECT state FROM tool_calls WHERE id = $1', [killToolCallId])).state, 'approval_pending', 'tool call state rolled back to pre-execution');
  assert.equal((await one('SELECT COUNT(*)::int AS c FROM tool_approvals WHERE tool_call_id = $1 AND consumed_at IS NOT NULL', [killToolCallId])).c, 0, 'approval not consumed by the killed attempt');
  assert.equal((await one("SELECT status FROM outbox WHERE command_id = $1", [toolCommandId])).status, 'pending', 'no automatic resend; row stays pending for the next worker pass');
  assert.equal((await one("SELECT COUNT(*)::int AS c FROM slot_reservations WHERE session_id = $1 AND released_at IS NULL", [killSessionId])).c, 1, 'reservation kept while outcome undetermined');
  await drain();
  assert.equal((await one('SELECT state FROM tool_calls WHERE id = $1', [killToolCallId])).state, 'succeeded', 'reprocessed exactly once after kill');
  assert.equal((await one('SELECT COUNT(*)::int AS c FROM mock_ticket_applications WHERE tool_call_id = $1', [killToolCallId])).c, 1, 'no double application after reprocessing');
  assert.equal((await one('SELECT COUNT(*)::int AS c FROM tool_approvals WHERE tool_call_id = $1 AND consumed_at IS NOT NULL', [killToolCallId])).c, 1, 'approval consumed exactly once');
  assert.equal((await one("SELECT attempts FROM outbox WHERE command_id = $1", [toolCommandId])).attempts, 1);

  await call(routes.complete, killSessionId, {});
  await drain();

  // ===== 3. 二重ワーカー起動（排他・exactly-once） =====
  const workers: { child: ChildProcess; exited: Promise<number | null> }[] = [];
  for (const port of [3907, 3908]) {
    const child = spawn(process.execPath, ['--import', 'tsx', 'worker/index.ts'], {
      env: { ...process.env, DATABASE_URL: testUrl, WORKER_HEALTH_PORT: String(port) },
      stdio: 'ignore',
    });
    children.push(child);
    workers.push({ child, exited: new Promise((resolve) => child.on('exit', resolve)) });
  }
  const enqueued: string[] = [];
  const permission = await one("SELECT id, version FROM interaction_requests WHERE id = 'request-permission'");
  enqueued.push((await call(routes.interactionDecision, permission.id, { expectedVersion: Number(permission.version), decision: 'allow' })).body.commandId as string);
  const budget = await one("SELECT id, version FROM interaction_requests WHERE id = 'request-budget'");
  enqueued.push((await call(routes.interactionDecision, budget.id, { expectedVersion: Number(budget.version), decision: 'allow' })).body.commandId as string);
  enqueued.push((await call(routes.complete, 'session-pm', {})).body.commandId as string);
  enqueued.push((await call(routes.complete, 'session-manual', {})).body.commandId as string);
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const pending = (await one("SELECT COUNT(*)::int AS c FROM outbox WHERE status = 'pending' OR status = 'processing'")).c;
    if (pending === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  for (const worker of workers) worker.child.kill('SIGTERM');
  for (const worker of workers) await worker.exited;
  assert.equal((await one("SELECT COUNT(*)::int AS c FROM outbox WHERE status <> 'completed'")).c, 0, 'both workers together drained the outbox');
  for (const commandId of enqueued) {
    const row = await one("SELECT o.status, o.attempts, (SELECT COUNT(*)::int FROM audit_events a WHERE a.action = 'mock_delivery_observed' AND a.target_id = o.command_id) AS audits FROM outbox o WHERE o.command_id = $1", [commandId]);
    assert.deepEqual([row.status, row.attempts, row.audits], ['completed', 1, 1], `command ${commandId} processed exactly once with two workers`);
  }
  const completionEvents = await one("SELECT COUNT(*)::int AS total, COUNT(DISTINCT session_id)::int AS distinct_sessions FROM session_events WHERE summary = 'モック実行の終了を確認し、枠を解放'");
  assert.deepEqual([completionEvents.total, completionEvents.distinct_sessions], [4, 4], 'session completion side effects applied exactly once per session under concurrent workers');

  const total = await one("SELECT COALESCE(SUM(attempts),0)::int AS attempts, COUNT(*)::int AS rows FROM outbox");
  assert.ok(total.attempts <= total.rows, 'no command was ever attempted more than once');
}

main().catch((error) => {
  console.error('Fault injection checks failed');
  console.error(error);
  process.exit(1);
});
