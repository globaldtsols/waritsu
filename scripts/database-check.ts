import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ensureDatabase, pool } from '../src/server/db';

async function main() {
  await ensureDatabase();

  // P13 Issue #68 シード検証（CTO/QA レビュー対応）: engineer v2 昇格状態、昇格監査が
  // DB 単位で 1 行であること、承認マトリクス 4 セルの値。
  // 昇格の再実行冪等は別プロセス 2 連打（`test:integration` が database-check を 2 回実行）で
  // 検証される。同一プロセス内では ensureDatabase がメモ化され 2 回目呼び出しは no-op
  // （src/server/db.ts の initialization ??=）になるため、ここでの 2 重呼び出しは検証にならない。
  const v2 = (await pool.query(
    "SELECT status, max_tool_calls::int AS max_tool_calls FROM agent_definition_versions WHERE id = 'agentdef-engineer-v2'",
  )).rows[0];
  assert.equal(v2.status, 'active', 'engineer v2（Tool 呼出し上限 5）が昇格済み');
  assert.equal(v2.max_tool_calls, 5, 'engineer v2 の承認値は max_tool_calls=5');
  const v1 = (await pool.query(
    "SELECT status FROM agent_definition_versions WHERE id = 'agentdef-engineer-v1'",
  )).rows[0];
  assert.equal(v1.status, 'retired', 'engineer v1 は退避済み');
  assert.equal((await pool.query(
    "SELECT COUNT(*)::int AS count FROM agent_definition_versions WHERE role = 'engineer' AND status = 'active'",
  )).rows[0].count, 1, 'engineer の active 定義は 1 件のみ');
  assert.equal((await pool.query(
    "SELECT COUNT(*)::int AS count FROM audit_events WHERE action = 'agent_definition_activated' AND target_id = 'agentdef-engineer-v2' AND details->>'triggeredBy' = 'seed'",
  )).rows[0].count, 1, 'シード昇格の監査は DB 単位で 1 行のみ（test:integration の 2 プロセス目でも 1 行のまま）');
  const policies = await pool.query(
    "SELECT runtime_environment, work_type, max_active_minutes::int AS minutes FROM usage_limit_policies ORDER BY runtime_environment, work_type",
  );
  assert.deepEqual(policies.rows.map((r) => [r.runtime_environment, r.work_type, Number(r.minutes)]).sort(), [
    ['cloud', 'code_development', 60],
    ['cloud', 'non_code_development', 30],
    ['on_prem', 'code_development', 480],
    ['on_prem', 'non_code_development', 240],
  ], 'P13 承認マトリクス 4 セル（Issue #68・2026-11-30 PO 承認）');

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

    // Issue #81（P12）: approval_ttl_minutes は DB CHECK（1..1440）で守る。
    // アプリ層の解決（resolveApprovalTtlMinutes）とは別に DB 側の不正値拒否を固定する。
    await client.query('SAVEPOINT approval_ttl_check');
    try {
      await client.query(
        `INSERT INTO agent_definition_versions (id, role, version_number, instructions, model, allowed_tools, max_tool_calls, approval_ttl_minutes, work_type, status, created_by)
         VALUES ($1, 'reviewer', 9901, 'TTL CHECK 検証', 'mock-model-v1', '{}', 0, 0, 'non_code_development', 'draft', 'integration-check')`,
        [`integration-${randomUUID()}`],
      );
      assert.fail('the database must reject approval_ttl_minutes outside 1..1440');
    } catch (error) {
      assert.equal((error as { code?: string }).code, '23514', 'CHECK 違反（23514）として拒否される');
    }
    await client.query('ROLLBACK TO SAVEPOINT approval_ttl_check');
    await client.query('SAVEPOINT approval_ttl_check_upper');
    try {
      await client.query(
        `INSERT INTO agent_definition_versions (id, role, version_number, instructions, model, allowed_tools, max_tool_calls, approval_ttl_minutes, work_type, status, created_by)
         VALUES ($1, 'reviewer', 9902, 'TTL CHECK 上界検証', 'mock-model-v1', '{}', 0, 1441, 'non_code_development', 'draft', 'integration-check')`,
        [`integration-${randomUUID()}`],
      );
      assert.fail('the database must reject approval_ttl_minutes above 1440');
    } catch (error) {
      assert.equal((error as { code?: string }).code, '23514', '上界 1440 超過も CHECK 違反として拒否される');
    }
    await client.query('ROLLBACK TO SAVEPOINT approval_ttl_check_upper');

    // Issue #69（P13）: usage_records の metric CHECK に cost_jpy を受け入れる
    // （クラウド月次予算の記録準備）。旧 metric 値は引き続き拒否される。
    const costRecord = await client.query(
      `INSERT INTO usage_records (session_id, metric, quantity, source, evidence)
       VALUES ($1, 'cost_jpy', 1200, 'worker', '{"provider":"mock"}'::jsonb) RETURNING id`,
      [sessionId],
    );
    assert.equal(costRecord.rowCount, 1, 'cost_jpy は metric CHECK を通過する');
    await client.query('SAVEPOINT budget_metric_check');
    try {
      await client.query(
        `INSERT INTO usage_records (session_id, metric, quantity, source, evidence)
         VALUES ($1, 'credits_used', 1, 'worker', '{}'::jsonb)`,
        [sessionId],
      );
      assert.fail('the database must reject metrics outside the allowed set');
    } catch (error) {
      assert.equal((error as { code?: string }).code, '23514', '未知の metric は CHECK 違反として拒否される');
    }
    await client.query('ROLLBACK TO SAVEPOINT budget_metric_check');
    await client.query('ROLLBACK');
    console.log('PostgreSQL constraints passed: five-slot limit, reservation exclusivity, request CAS, idempotency, approval TTL CHECK, budget cost_jpy metric CHECK, and outbox atomicity.');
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
