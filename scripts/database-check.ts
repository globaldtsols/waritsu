import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ensureDatabase, pool } from '../src/server/db';

async function main() {
  await ensureDatabase();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const slots = await client.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM agent_slots');
    assert.equal(Number(slots.rows[0].count), 5, 'database must contain exactly five configured slots');

    await client.query('SAVEPOINT slot_limit');
    try {
      await client.query("INSERT INTO agent_slots (slot_number, role, label) VALUES (6, 'reviewer', 'invalid')");
      assert.fail('the database must reject a sixth slot');
    } catch (error) {
      assert.equal((error as { code?: string }).code, '23514');
    }
    await client.query('ROLLBACK TO SAVEPOINT slot_limit');

    const sessionId = `integration-${randomUUID()}`;
    await client.query(
      "INSERT INTO sessions (id, slot_number, state) VALUES ($1, 1, 'unknown')",
      [sessionId],
    );
    await client.query('SAVEPOINT active_reservation');
    try {
      await client.query('INSERT INTO slot_reservations (slot_number, session_id) VALUES (1, $1)', [sessionId]);
      assert.fail('the database must reject a second unreleased reservation for one slot');
    } catch (error) {
      assert.equal((error as { code?: string }).code, '23505');
    }
    await client.query('ROLLBACK TO SAVEPOINT active_reservation');

    await client.query('SAVEPOINT interaction_cas');
    const accepted = await client.query(
      `UPDATE interaction_requests SET state = 'responding'
       WHERE id = 'request-permission' AND version = 1 AND state = 'open'`,
    );
    const stale = await client.query(
      `UPDATE interaction_requests SET state = 'responding'
       WHERE id = 'request-permission' AND version = 1 AND state = 'open'`,
    );
    assert.equal(accepted.rowCount, 1, 'the expected request version is accepted once');
    assert.equal(stale.rowCount, 0, 'a duplicate/stale request version is rejected');
    await client.query('ROLLBACK TO SAVEPOINT interaction_cas');

    const commandId = randomUUID();
    const idempotencyKey = `integration-${randomUUID()}`;
    await client.query(
      `INSERT INTO commands (id, session_id, interaction_id, request_version, command_type, payload, payload_hash, idempotency_key, actor_id, state)
       VALUES ($1, 'session-pm', 'request-permission', 1, 'permission_decision', '{"decision":"allow"}'::jsonb, 'integration-hash', $2, 'integration-check', 'pending')`,
      [commandId, idempotencyKey],
    );
    await client.query('INSERT INTO outbox (command_id) VALUES ($1)', [commandId]);
    const pendingOutbox = await client.query('SELECT status FROM outbox WHERE command_id = $1', [commandId]);
    assert.equal(pendingOutbox.rows[0].status, 'pending', 'the command and outbox are created together');
    await client.query('SAVEPOINT idempotency_key');
    try {
      await client.query(
        `INSERT INTO commands (id, session_id, interaction_id, request_version, command_type, payload, payload_hash, idempotency_key, actor_id, state)
         VALUES ($1, 'session-pm', 'request-permission', 1, 'permission_decision', '{"decision":"allow"}'::jsonb, 'integration-hash', $2, 'integration-check', 'pending')`,
        [randomUUID(), idempotencyKey],
      );
      assert.fail('the database must reject a repeated actor/idempotency key');
    } catch (error) {
      assert.equal((error as { code?: string }).code, '23505');
    }
    await client.query('ROLLBACK TO SAVEPOINT idempotency_key');
    await client.query('ROLLBACK');
    console.log('PostgreSQL constraints passed: five-slot limit, reservation exclusivity, request CAS, idempotency, and outbox atomicity.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
