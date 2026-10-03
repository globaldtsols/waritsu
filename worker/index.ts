import { createServer } from 'node:http';
import { ensureDatabase, pool, withTransaction } from '../src/server/db';

async function processOne(): Promise<boolean> {
  return withTransaction(async (client) => {
    const result = await client.query(`
      SELECT o.command_id, c.session_id, c.interaction_id, c.task_id, c.request_version,
        c.command_type, c.payload
      FROM outbox o
      JOIN commands c ON c.id = o.command_id
      WHERE o.status = 'pending'
      ORDER BY o.created_at
        FOR UPDATE OF o SKIP LOCKED
      LIMIT 1
    `);
    if (!result.rowCount) return false;

    const command = result.rows[0];
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [command.session_id]);
    const decision = command.payload.decision as string | undefined;
    const nextSessionState = ['permission_decision', 'budget_decision'].includes(command.command_type) && decision === 'deny'
      ? 'blocked'
      : 'running';

    if (command.interaction_id) {
      const interaction = await client.query(
        `UPDATE interaction_requests SET state = 'resolved'
         WHERE id = $1 AND state = 'responding' AND version = $2`,
        [command.interaction_id, command.request_version],
      );
      if (interaction.rowCount !== 1) {
        await client.query("UPDATE commands SET state = 'failed' WHERE id = $1", [command.command_id]);
        await client.query(
          "UPDATE outbox SET status = 'completed', processed_at = NOW() WHERE command_id = $1",
          [command.command_id],
        );
        return true;
      }
    }

    if (command.command_type === 'complete_session') {
      await client.query(
        `UPDATE sessions SET state = 'completed', termination_evidence = 'mock_adapter_completed',
         released_at = NOW(), last_synced_at = NOW(), version = version + 1 WHERE id = $1`,
        [command.session_id],
      );
      await client.query('UPDATE slot_reservations SET released_at = NOW() WHERE session_id = $1 AND released_at IS NULL', [command.session_id]);
      await client.query("UPDATE tasks SET status = 'review_pending', updated_at = NOW() WHERE id = $1", [command.task_id]);
    } else {
      await client.query(
        `UPDATE sessions SET state = $2, last_response_at = NOW(), last_synced_at = NOW(), version = version + 1
         WHERE id = $1`,
        [command.session_id, nextSessionState],
      );
      if (command.command_type === 'start_task') {
        await client.query("UPDATE tasks SET status = 'in_progress', updated_at = NOW() WHERE id = $1", [command.task_id]);
      }
    }
    await client.query(
      `UPDATE commands SET state = 'delivered_observed' WHERE id = $1`,
      [command.command_id],
    );
    await client.query(
      `UPDATE outbox SET status = 'completed', attempts = attempts + 1, processed_at = NOW()
       WHERE command_id = $1`,
      [command.command_id],
    );
    await client.query(
      `INSERT INTO session_events (session_id, event_type, summary)
       VALUES ($1, 'mock_observed', $2)`,
      [command.session_id, command.command_type === 'answer_question'
        ? 'モックセッションが回答を受信し、作業を再開'
        : command.command_type === 'start_task'
          ? '空き枠を予約し、モックTaskを開始'
          : command.command_type === 'complete_session'
            ? 'モック実行の終了を確認し、枠を解放'
            : `モックセッションが人間の判断を反映し、${nextSessionState === 'running' ? '作業を再開' : '停止状態を維持'}`],
    );
    await client.query(
      `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
       VALUES ('mock-worker', 'system', 'mock_delivery_observed', $1, $2::jsonb)`,
      [command.command_id, JSON.stringify({ sessionId: command.session_id, state: nextSessionState })],
    );
    return true;
  });
}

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
