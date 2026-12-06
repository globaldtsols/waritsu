import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

// PH9（Issue #8・AT13）: AgentAdapter 契約試験（mock レベル）。
// 1) 能力表の completeness と gated 維持（実ランタイムは unverified/unsupported のまま）
// 2) MockAdapter の子エージェント検知/隔離契約: ホワイトリスト=検知継続、
//    根拠なし=隔離+人間判断、判断中は新規子発生を拒否、allow=都度根拠、deny=隔離維持
// 3) 能力ゲート: 非 supported provider の報告拒否、契約済み mock の complete まで通常ライフサイクル
async function main() {
  const sourceUrl = process.env.DATABASE_URL;
  if (!sourceUrl) throw new Error('DATABASE_URL is required');
  const databaseName = `agentstack_contract_${process.pid}`;
  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = '/postgres';
  const testUrl = new URL(sourceUrl);
  testUrl.pathname = `/${databaseName}`;
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  await admin.end();
  process.env.DATABASE_URL = testUrl.toString();

  const { pool, ensureDatabase, query } = await import('../src/server/db');
  try {
    await ensureDatabase();
    await run(query);
    console.log('Adapter contract checks passed: capability table complete and gated, child-agent whitelist=detected, no-basis=isolated with human decision, refusal blocks new children while pending, per-event allow basis, deny keeps isolation and stops the session, non-supported provider reports rejected, complete/slot-release lifecycle intact, IdP LLM permission fail-closed on task start with audited snapshot.');
  } finally {
    await pool.end();
    const cleanup = new Client({ connectionString: adminUrl.toString() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await cleanup.end();
  }
}

type Query = (text: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[] }>;

async function run(query: Query) {
  const { processOne } = await import('../worker/process');
  const { capabilityEnabled, providerCapabilities } = await import('../src/contracts/agent-adapter');
  const routes = {
    childAgents: (await import('../src/app/api/v1/sessions/[id]/child-agents/route')).POST,
    decide: (await import('../src/app/api/v1/interactions/[id]/decisions/route')).POST,
    complete: (await import('../src/app/api/v1/sessions/[id]/complete/route')).POST,
  };
  const one = async (text: string, values?: unknown[]) => (await query(text, values)).rows[0];
  const drain = async () => { while (await processOne()) { /* run until idle */ } };

  async function post(handler: (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>,
    id: string, body: object, key = randomUUID()) {
    const request = new Request('http://localhost/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
    const response = await handler(request, { params: Promise.resolve({ id }) });
    return { status: response.status, body: await response.json() };
  }
  const report = (childRef: string, childKind: string, key = randomUUID()) =>
    post(routes.childAgents, 'session-engineer', { childRef, childKind }, key);

  // 稼働時間マトリクスの干渉を防ぎ、契約試験に専念する（engineer はシードで v2 が active。
  // 定義上限 0 は「マトリクス値適用」を意味するが、契約試験は短時間で発火しない）。
  await query("UPDATE agent_definition_versions SET max_active_minutes = 0 WHERE id = 'agentdef-engineer-v2'");

  // 1) 能力表の実値: mock と実測 PASS 済みの strata_onprem 3 能力以外は supported を許さない。
  //    （実測未了の能力を発火させない・HR14-05。実測根拠は scripts/strata-contract-check.ts）
  const strataVerified = ['start', 'tool_call', 'usage'];
  assert.equal(capabilityEnabled('mock', 'child_agents'), true, 'mock child-agent detection is contract-verified');
  assert.equal(capabilityEnabled('mock', 'usage'), false, 'unmeasured usage stays disabled (HR14-05)');
  assert.equal(capabilityEnabled('genspark_manual', 'start'), false, 'manual provider stays launch-gated');
  for (const [provider, caps] of Object.entries(providerCapabilities)) {
    if (provider === 'mock') continue;
    const supported = Object.keys(caps).filter((c) => (caps as Record<string, string>)[c] === 'supported').sort();
    if (provider === 'strata_onprem') {
      assert.deepEqual(supported, [...strataVerified].sort(), 'strata_onprem supported set must match contract-verified capabilities');
      assert.equal(capabilityEnabled('strata_onprem', 'child_agents'), false, 'unverified child-agent detection stays disabled');
      continue;
    }
    assert.ok(supported.length === 0, `${provider} must have no supported capability`);
  }

  // 2) 抑制根拠あり（定義ホワイトリスト内）: 検知のみ記録し、セッションは継続。
  await query("UPDATE agent_definition_versions SET allowed_child_agents = ARRAY['mock_research_subagent'] WHERE id = 'agentdef-engineer-v2'");
  const whitelisted = await report('child-001', 'mock_research_subagent');
  assert.equal(whitelisted.status, 201);
  assert.equal(whitelisted.body.state, 'detected');
  assert.match(whitelisted.body.suppressionBasis, /^definition:agentdef-engineer-v2$/);
  assert.deepEqual(
    (await one("SELECT state, suppression_basis, decided_at FROM child_agent_events WHERE child_ref = 'child-001'")),
    { state: 'detected', suppression_basis: 'definition:agentdef-engineer-v2', decided_at: null },
  );
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM session_events WHERE session_id = 'session-engineer' AND event_type = 'child_agent_detected'")).count, 1);
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM audit_events WHERE action = 'child_agent_detected'")).count, 1);
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-engineer'")).state, 'waiting_input', 'whitelisted child does not stop the session');

  // 同一 child_ref の再報告は隔離を進めず同一事実を返す（申告の冪等性）。
  const replay = await report('child-001', 'mock_research_subagent');
  assert.equal(replay.status, 201);
  assert.equal(replay.body.id, whitelisted.body.id);
  assert.equal(replay.body.duplicateRef, true);
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM child_agent_events WHERE child_ref = 'child-001'")).count, 1);

  // 3) 抑制根拠なし: 即隔離し、人間判断 interaction を立てる。セッション自体は稼働維持。
  const isolated = await report('child-002', 'unknown_worker');
  assert.equal(isolated.status, 201);
  assert.equal(isolated.body.state, 'isolated');
  const isolationId = isolated.body.interactionId;
  assert.ok(isolationId?.startsWith('request-child-'));
  const isolationEvent = await one("SELECT state, interaction_id, suppression_basis FROM child_agent_events WHERE child_ref = 'child-002'");
  assert.deepEqual([isolationEvent.state, isolationEvent.interaction_id, isolationEvent.suppression_basis], ['isolated', isolationId, null]);
  assert.deepEqual(
    (await one("SELECT kind, state FROM interaction_requests WHERE id = $1", [isolationId])),
    { kind: 'permission', state: 'open' },
  );
  // Issue #81（P12）: 隔離 interaction の失効もピン中定義版の TTL 基準（既定 240 分・DB 時計）。
  const isolationWindow = Number((await one(
    'SELECT EXTRACT(EPOCH FROM (expires_at - clock_timestamp())) / 60 AS mins FROM interaction_requests WHERE id = $1',
    [isolationId],
  )).mins);
  assert.ok(isolationWindow > 235 && isolationWindow <= 240, `isolation interaction expires at the pinned definition TTL (default 240m): ${isolationWindow}`);
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM session_events WHERE session_id = 'session-engineer' AND event_type = 'child_agent_isolated'")).count, 1);
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-engineer'")).state, 'waiting_input', 'isolation scopes impact to the child, not the parent session');

  // 4) 判断未完了の間の新規子発生は拒否（AT13 新規起動停止）。
  const refused = await report('child-003', 'unknown_worker_2');
  assert.equal(refused.status, 409);
  assert.equal(refused.body.isolationInteractionId, isolationId);
  assert.equal((await one("SELECT state FROM child_agent_events WHERE child_ref = 'child-003'")).state, 'refused_while_isolated');
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM session_events WHERE session_id = 'session-engineer' AND event_type = 'child_agent_refused'")).count, 1);

  // 5) 能力ゲート: 非 supported provider の枠では報告を受け付けない（契約未検証 provider は停止）。
  await query("UPDATE agent_slots SET provider = 'genspark_manual' WHERE slot_number = (SELECT slot_number FROM sessions WHERE id = 'session-engineer')");
  const gated = await report('child-004', 'unknown_worker_3');
  assert.equal(gated.status, 409);
  assert.match(gated.body.error, /capability is not verified/);
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM child_agent_events WHERE child_ref = 'child-004'")).count, 0, 'rejected by capability gate before recording');
  await query("UPDATE agent_slots SET provider = 'mock' WHERE slot_number = (SELECT slot_number FROM sessions WHERE id = 'session-engineer')");

  // 6) allow: 都度の抑制根拠として判断 interaction ID を記録。dry 後は同種でも再判断が必要。
  assert.equal((await post(routes.decide, isolationId, { expectedVersion: 1, decision: 'allow' })).status, 202);
  await drain();
  const allowed = await one("SELECT state, suppression_basis, decided_at FROM child_agent_events WHERE child_ref = 'child-002'");
  assert.equal(allowed.state, 'human_allowed');
  assert.equal(allowed.suppression_basis, `decision:${isolationId}`);
  assert.ok(allowed.decided_at, 'decision timestamp recorded');
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-engineer'")).state, 'running');
  assert.equal((await one("SELECT quantity::int AS quantity FROM usage_records WHERE session_id = 'session-engineer' AND metric = 'intervention'")).quantity, 1, 'child decision counted as intervention');

  // 同じ kind でも根拠は 1 事件分のみ: 再度隔離され、deny は隔離維持＋セッション自動進行停止。
  const second = await report('child-005', 'unknown_worker');
  assert.equal(second.status, 201);
  assert.equal(second.body.state, 'isolated', 'allow does not become a standing basis for the same kind');
  assert.equal((await post(routes.decide, second.body.interactionId, { expectedVersion: 1, decision: 'deny' })).status, 202);
  await drain();
  const denied = await one("SELECT state, suppression_basis, decided_at FROM child_agent_events WHERE child_ref = 'child-005'");
  assert.deepEqual([denied.state, denied.suppression_basis], ['human_denied', null]);
  assert.ok(denied.decided_at, 'deny decision timestamp recorded');
  assert.equal((await one("SELECT state FROM sessions WHERE id = 'session-engineer'")).state, 'blocked', 'deny keeps isolation and stops the session');

  // 7) 停止後の報告拒否と、契約済み mock の通常ライフサイクル（complete→枠解放）。
  const afterBlocked = await report('child-006', 'unknown_worker_4');
  assert.equal(afterBlocked.status, 409);
  assert.equal((await post(routes.complete, 'session-engineer', {})).status, 202);
  await drain();
  const done = await one("SELECT state, termination_evidence, released_at FROM sessions WHERE id = 'session-engineer'");
  assert.deepEqual([done.state, done.termination_evidence], ['completed', 'mock_adapter_completed']);
  assert.ok(done.released_at, 'slot released on completion');
  const afterRelease = await report('child-007', 'unknown_worker_5');
  assert.equal(afterRelease.status, 409, 'released sessions accept no child reports');

  // 8) Issue #48 Phase 1: Task 起動時の LLM 利用許可は fail-closed。
  //    モック認証（local-developer → 移行 admin 相当）で seed 済み許可 admin×mock=true を
  //    経由して起動でき、許可リストを反転した同一条件は 403 で拒否され監査に残る。
  const { POST: startTask } = await import('../src/app/api/v1/tasks/[id]/start/route');
  const startWithKey = async (taskId: string, key = randomUUID()) => {
    const response = await startTask(new Request('http://localhost/api', { method: 'POST', headers: { 'Idempotency-Key': key } }), { params: Promise.resolve({ id: taskId }) });
    return { status: response.status, body: await response.json() };
  };
  const seedStartableTask = (taskId: string) => (async () => {
    await query("INSERT INTO artifacts (id, kind, title) VALUES ($1, 'development_requirement', $2)", [taskId, `contract #48 ${taskId}`]);
    await query(`INSERT INTO artifact_versions (id, artifact_id, version_number, content, checksum, author_id, author_type, status)
      VALUES ($2, $1, 1, '{}'::jsonb, 'contract', 'contract', 'human', 'approved')`, [taskId, `${taskId}-ver`]);
    await query("INSERT INTO tasks (id, title, status, priority, requirement_version_id, assignee_role) VALUES ($1, $2, 'queued', 'high', $3, 'engineer')", [taskId, `contract #48 ${taskId}`, `${taskId}-ver`]);
  })();
  const releaseSlot48 = (sessionId: string) =>
    query('UPDATE slot_reservations SET released_at = NOW() WHERE session_id = $1', [sessionId]);

  const allowedTask = 'task-48-allowed';
  await seedStartableTask(allowedTask);
  const allowedStart = await startWithKey(allowedTask);
  assert.equal(allowedStart.status, 202);
  assert.equal(allowedStart.body.state, 'starting');
  const allowedAudit = await one(
    "SELECT details FROM audit_events WHERE action = 'mock_task_start_requested' AND target_id = $1",
    [allowedTask],
  );
  assert.equal(allowedAudit.details.llmPermissionRole, 'admin', 'permission snapshot recorded on allow');
  assert.ok(allowedAudit.details.llmPermissionSnapshotId, 'snapshot id recorded');
  assert.equal((await one('SELECT COUNT(*)::int AS count FROM role_permission_snapshots')).count, 1, 'permission settings snapshotted');
  await releaseSlot48(allowedStart.body.sessionId);

  // 許可リストを admin×mock=false に反転すると、起動は fail-closed で拒否される。
  await query("UPDATE role_provider_allowlist SET allowed = false WHERE role = 'admin' AND provider = 'mock'");
  const deniedTask = 'task-48-denied';
  await seedStartableTask(deniedTask);
  const deniedStart = await startWithKey(deniedTask);
  assert.equal(deniedStart.status, 403);
  assert.equal(deniedStart.body.reason, 'provider_not_allowed');
  const deniedAudit = await one(
    "SELECT details FROM audit_events WHERE action = 'llm_permission_denied' AND target_id = $1",
    [deniedTask],
  );
  assert.deepEqual([deniedAudit.details.provider, deniedAudit.details.reason], ['mock', 'provider_not_allowed']);
  assert.equal((await one("SELECT COUNT(*)::int AS count FROM sessions WHERE task_id = $1", [deniedTask])).count, 0, 'denied start creates no session');

  // 許可を戻すと再び受け入れられる（台帳変更の復旧性）。
  await query("UPDATE role_provider_allowlist SET allowed = true WHERE role = 'admin' AND provider = 'mock'");
  const restoredTask = 'task-48-restored';
  await seedStartableTask(restoredTask);
  const restoredStart = await startWithKey(restoredTask);
  assert.equal(restoredStart.status, 202);
  assert.equal(restoredStart.body.state, 'starting');
  await releaseSlot48(restoredStart.body.sessionId);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
