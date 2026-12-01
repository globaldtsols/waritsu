// Issue #40（PH10/M3・G3 実ランタイムゲート）: Strata on-prem live 枠の実行 driver。
//
// 設計契約（CTO 助言反映）:
//  - turn は「2 段 claim」: (1) turn 行に lease + claim_token を付けて取得 →
//    (2) Provider 呼び出し → (3) token fence 付き commit。Provider 呼び出しを DB
//    トランザクション（session advisory lock）内に置かない（長時間ロックで worker を
//    止めないため）。lease 過期の in_progress は in_doubt 扱いで再クレーム可。
//  - Tool は必ず人間の承認を経由（proposeToolCallLocked 経由）。driver は
//    decisions を絶対に自動承認しない。1 turn あたり提案は 1 件のみ: 同一応答に
//    並列 tool_calls が含まれても先頭のみ提案し、残りは台帳化せず events に記録。
//  - finish_reason が未観測の応答は 'stop' と仮定せず turn 失敗（fail-open 禁止）。
//  - commit 開始時に自 claim を FOR UPDATE で再確認し、takeover 済みなら throw で
//    ロールバック（失効 claim での台帳書き込み経路を作らない）。
//  - Provider 応答中に session が running でなくなった場合、[COMPLETE] でも
//    complete_session を積まず人間へ問う（未回答 interaction 同様の fail-closed）。
//  - 起動時検証: TIMEOUT_MS < LEASE_SECONDS×1000（応答中の lease 過期による
//    Provider 二重叩き＝課金二重化を fail-fast で防ぐ）。
//  - [COMPLETE] sentinel は finish_reason=stop かつ tool_calls 無しでのみ有効。
//    Tool 未照合（approved/executing/outcome_unknown）があれば終了せず人間へ問う。
//  - turn 失敗時は session を waiting_input にして自動進行を止める。同じ turn を
//    再実行できるが、人間が質問に回答するまで claim されない（自動再試行しない）。
//  - kill switch: claim 前・commit 前にチェック。commit 前の結果は破棄し turn は
//    in_progress のまま（lease 過期後 reclaim）。台帳は commit 時のみ（exactly-once）。
//  - usage は観測値のみ台帳化（Provider が usage を返さない場合は行を作らない）。
//
// live 枠の outbox 処理（承認済み Tool 実行・終了コマンド）も本 driver が
// processOne() を呼んで前進させる（worker/index.ts は mock 枠担当のまま）。
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { strataChat, strataModels, type StrataChatResult, type StrataMessage, type StrataToolSpec } from '../src/contracts/strata-client';
import { proposeToolCallLocked, type ProposalResult } from '../src/domain/tool-proposal';
import { ApiError, audit, hashPayload } from '../src/server/api';
import { ensureDatabase, pool, withTransaction } from '../src/server/db';
import { killSwitchActive } from '../src/server/kill-switch';
import { enforceUsageLimits, processOne } from './process';

const RUNTIME_ACTOR = { id: 'strata-runtime', role: 'system' } as const;
const COMPLETE_SENTINEL = '[COMPLETE]';
const CONTENT_CAP = 8000;
const PROMPT_CAP = 400;

export type RuntimeConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxTurns: number;
  leaseSeconds: number;
};

export function runtimeConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const baseUrl = (env.AGENTSTACK_STRATA_BASE_URL ?? '').trim();
  const apiKey = (env.AGENTSTACK_STRATA_API_KEY ?? '').trim();
  const model = (env.AGENTSTACK_STRATA_MODEL ?? '').trim();
  if (!baseUrl || !apiKey || !model) {
    throw new Error('AGENTSTACK_STRATA_BASE_URL, AGENTSTACK_STRATA_API_KEY and AGENTSTACK_STRATA_MODEL are required for the Strata runtime driver');
  }
  const int = (name: string, fallback: number) => {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
    return value;
  };
  const config = {
    baseUrl,
    apiKey,
    model,
    timeoutMs: int('AGENTSTACK_STRATA_TIMEOUT_MS', 30_000),
    maxTurns: int('AGENTSTACK_STRATA_MAX_TURNS', 8),
    leaseSeconds: int('AGENTSTACK_STRATA_LEASE_SECONDS', 120),
  };
  // Provider 応答中に lease が過期すると別 driver が同 turn を reclaim し実 API を二重叩き
  // （課金・side effect 二重化）するため、timeout は lease より短いことを起動時に強制（EE 指摘 #2）。
  if (config.timeoutMs >= config.leaseSeconds * 1000) {
    throw new Error('AGENTSTACK_STRATA_TIMEOUT_MS must be shorter than AGENTSTACK_STRATA_LEASE_SECONDS in milliseconds');
  }
  return config;
}

// live 枠で Provider に公開する Tool は人間承認必須の mock_ticket_update のみ。
// JSON Schema は tool_definitions / mockTicketUpdateSchema と一致させること。
export const RUNTIME_TOOLS: StrataToolSpec[] = [{
  type: 'function',
  function: {
    name: 'mock_ticket_update',
    description: 'Update the status and comment of a mock ticket. The call only creates a proposal that requires human approval; it is not applied immediately.',
    parameters: {
      type: 'object',
      properties: {
        ticketId: { type: 'string', pattern: '^DEMO-\\d{3}$', description: 'Mock ticket id, e.g. DEMO-001' },
        status: { type: 'string', enum: ['open', 'in_progress', 'done'], description: 'Status to set' },
        comment: { type: 'string', maxLength: 500, description: 'Optional comment' },
      },
      required: ['ticketId', 'status'],
      additionalProperties: false,
    },
  },
}];

type ClaimedTurn = { sessionId: string; turn: number; token: string };

function truncate(text: string | null | undefined, cap: number): string | null {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  return trimmed.length > cap ? `${trimmed.slice(0, cap)}…` : trimmed;
}

function classifyError(error: unknown): string {
  if (error instanceof Error) {
    const status = /HTTP (\d{3})/.exec(error.message);
    if (status) return `provider_error_${status[1]}`;
    if (error.name === 'TimeoutError' || /timeout|time-out/i.test(error.message)) return 'provider_timeout';
    if (error.name === 'AbortError') return 'provider_aborted';
    return 'provider_network_error';
  }
  return 'provider_network_error';
}

// commit txn 内で失敗を検知した場合は TurnFailure を throw して txn を
// ロールバックさせ、strataTick 側で failTurn（別 txn）に変換する。
class TurnFailure extends Error {
  constructor(readonly reason: string, readonly result?: StrataChatResult) {
    super(`Strata turn failed: ${reason}`);
  }
}

// stage 1: クレーム（turn 行のみの短命 txn。Provider 呼び出しは含まない）。
async function claimTurn(cfg: RuntimeConfig): Promise<ClaimedTurn | null> {
  return withTransaction(async (client) => {
    const candidate = await client.query(
      `SELECT se.id AS session_id, COALESCE(MAX(t.turn), 0) + 1 AS next_turn,
              MAX(t.turn) FILTER (WHERE t.state <> 'completed') AS open_turn,
              MAX(t.state) FILTER (WHERE t.state <> 'completed') AS open_state,
              MAX(t.claimed_at) FILTER (WHERE t.state = 'in_progress') AS claimed_at,
              MAX(t.lease_seconds) FILTER (WHERE t.state = 'in_progress') AS lease_seconds
       FROM sessions se
       JOIN agent_slots sl ON sl.slot_number = se.slot_number
       LEFT JOIN strata_turns t ON t.session_id = se.id
       WHERE se.released_at IS NULL AND se.state = 'running'
         AND sl.enabled AND sl.provider = 'strata_onprem' AND sl.mode = 'live'
       GROUP BY se.id
       HAVING COUNT(*) FILTER (WHERE t.state IN ('completed', 'failed', 'superseded')) < $1
       ORDER BY MIN(se.started_at)
       LIMIT 1`,
      [cfg.maxTurns],
    );
    if (!candidate.rowCount) return null;
    const row = candidate.rows[0];
    const retry = row.open_turn != null;
    const targetTurn = retry ? Number(row.open_turn) : Number(row.next_turn);
    if (retry && row.open_state === 'in_progress') {
      // lease 過期の in_progress のみ in_doubt として reclaim 対象（前の driver が
      // 応答不能と判断される時刻になるまで待つ = 自動再試行ではない）。
      const expired = new Date(row.claimed_at).getTime() < Date.now() - Number(row.lease_seconds) * 1000;
      if (!expired) return null;
    }
    const token = randomUUID();
    if (retry) {
      const claimed = await client.query(
        `UPDATE strata_turns SET state = 'in_progress', claim_token = $3, claimed_at = NOW(),
           lease_seconds = $4, updated_at = NOW()
         WHERE session_id = $1 AND turn = $2
           AND (state IN ('failed', 'superseded')
                OR (state = 'in_progress' AND claimed_at < NOW() - (lease_seconds * INTERVAL '1 second')))
         RETURNING turn`,
        [row.session_id, targetTurn, token, cfg.leaseSeconds],
      );
      if (!claimed.rowCount) return null; // 競合: 別 driver が先に取得
      await client.query(
        `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'runtime_turn_reclaimed', $2)`,
        [row.session_id, `turn ${targetTurn} を reclaim（前回の state: ${row.open_state}）`],
      );
    } else {
      const inserted = await client.query(
        `INSERT INTO strata_turns (id, session_id, turn, state, claim_token, claimed_at, lease_seconds, model)
         VALUES ($5, $1, $2, 'in_progress', $3, NOW(), $4, $6)
         ON CONFLICT (session_id, turn) DO NOTHING RETURNING turn`,
        [row.session_id, targetTurn, token, cfg.leaseSeconds, `${row.session_id}:${targetTurn}`, cfg.model],
      );
      if (!inserted.rowCount) return null; // 競合: 別 driver が先に作成
    }
    // 取得直後に枠の状態が変わっていたら即放弃（fail-closed）。
    const stillLive = await client.query(
      `SELECT 1 FROM sessions se JOIN agent_slots sl ON sl.slot_number = se.slot_number
       WHERE se.id = $1 AND se.state = 'running' AND se.released_at IS NULL AND sl.enabled AND sl.mode = 'live'`,
      [row.session_id],
    );
    if (!stillLive.rowCount) {
      await client.query(
        `UPDATE strata_turns SET reason = 'slot_not_live_at_claim', updated_at = NOW() WHERE session_id = $1 AND turn = $2 AND claim_token = $3`,
        [row.session_id, targetTurn, token],
      );
      return null;
    }
    return { sessionId: row.session_id, turn: targetTurn, token };
  });
}

async function buildTranscript(claim: ClaimedTurn, cfg: RuntimeConfig): Promise<StrataMessage[]> {
  const head = await pool.query(
    `SELECT d.instructions AS definition_instructions, t.title AS task_title
     FROM sessions se
     LEFT JOIN agent_definition_versions d ON d.id = se.agent_definition_version_id
     LEFT JOIN tasks t ON t.id = se.task_id
     WHERE se.id = $1`,
    [claim.sessionId],
  );
  const context = head.rows[0] ?? {};
  const messages: StrataMessage[] = [{
    role: 'system',
    content: [
      `あなたはエージェント枠で稼働する Strata（モデル: ${cfg.model}）です。`,
      context.definition_instructions ?? '',
      '',
      '# 実行プロトコル（必須）',
      `- 作業が完了したら、最後のメッセージ本文に ${COMPLETE_SENTINEL} だけを出力してください。`,
      `- ${COMPLETE_SENTINEL} は Tool 呼び出しを含まない応答（finish_reason=stop）でのみ有効です。Tool 実行中・承認待ち・結果不明の Tool がある間は完了を宣言しないでください。`,
      '- Tool は人間承認が必要なため、提案のみ行い、その場で完了を主張しないでください。',
      '- 秘密情報・API キー・個人の機微情報は出力しないでください。',
    ].filter(Boolean).join('\n'),
  }];
  if (context.task_title) {
    messages.push({ role: 'user', content: `# Task\n${String(context.task_title)}（詳細は承認済み指示と会話履歴に従ってください）` });
  }

  const history = await pool.query(
    `SELECT turn, content, tool_calls FROM strata_turns
     WHERE session_id = $1 AND state = 'completed' ORDER BY turn`,
    [claim.sessionId],
  );
  for (const h of history.rows) {
    const calls = Array.isArray(h.tool_calls) ? h.tool_calls : [];
    for (const call of calls) {
      messages.push({ role: 'assistant', content: `[Tool提案] ${call.function?.name ?? 'unknown'} ${JSON.stringify(call.function?.arguments ?? '')}` });
      let outcome = '状態不明（人間の承認待ち）';
      if (call.proposal_id) {
        const tc = await pool.query('SELECT state, result FROM tool_calls WHERE id = $1', [call.proposal_id]);
        if (tc.rowCount) outcome = `${tc.rows[0].state} ${JSON.stringify(tc.rows[0].result ?? {})}`;
      }
      messages.push({ role: 'user', content: `[Tool結果] ${call.function?.name ?? 'unknown'}: ${outcome}` });
    }
    if (h.content) messages.push({ role: 'assistant', content: String(h.content) });
  }

  // 失敗 turn の質問に対する人間の回答（回答が適用された後のみ再クレームされる）。
  const answers = await pool.query(
    `SELECT i.title, c.payload->>'answer' AS answer
     FROM interaction_requests i
     JOIN commands c ON c.interaction_id = i.id AND c.command_type = 'answer_question' AND c.state = 'delivered_observed'
     WHERE i.session_id = $1 AND i.kind = 'question'
     ORDER BY i.created_at`,
    [claim.sessionId],
  );
  for (const a of answers.rows) {
    messages.push({ role: 'user', content: `人間の回答（${a.title}）: ${a.answer}` });
  }
  return messages;
}

type SettleFields = {
  state: 'completed' | 'failed';
  content?: string | null;
  toolCalls?: unknown;
  usage?: StrataChatResult['usage'];
  finishReason?: string | null;
  interactionId?: string | null;
  reason?: string | null;
};

// 台帳 commit は必ず claim_token fence 付き（lease takeover で二重 commit しない）。
async function settleTurn(client: PoolClient, claim: ClaimedTurn, fields: SettleFields): Promise<boolean> {
  const settled = await client.query(
    `UPDATE strata_turns SET state = $4, content = $5, tool_calls = $6, usage_jsonb = $7,
       finish_reason = $8, interaction_id = COALESCE($9, interaction_id), reason = $10, updated_at = NOW()
     WHERE session_id = $1 AND turn = $2 AND state = 'in_progress' AND claim_token = $3`,
    [claim.sessionId, claim.turn, claim.token, fields.state,
      truncate(fields.content, CONTENT_CAP), fields.toolCalls ? JSON.stringify(fields.toolCalls) : null,
      fields.usage ? JSON.stringify(fields.usage) : null,
      fields.finishReason ?? null, fields.interactionId ?? null, fields.reason ?? null],
  );
  return settled.rowCount === 1;
}

async function recordUsage(client: PoolClient, claim: ClaimedTurn, cfg: RuntimeConfig, fields: SettleFields): Promise<void> {
  const metrics: Array<[string, number | undefined]> = [
    ['tokens_prompt', fields.usage?.prompt_tokens],
    ['tokens_completion', fields.usage?.completion_tokens],
  ];
  for (const [metric, value] of metrics) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) continue; // 観測できない値は捏造しない
    await client.query(
      `INSERT INTO usage_records (session_id, metric, quantity, source, evidence)
       VALUES ($1, $2, $3, 'strata_runtime', $4::jsonb)`,
      [claim.sessionId, metric, value, JSON.stringify({
        strataTurn: claim.turn, model: cfg.model, finish_reason: fields.finishReason ?? null,
      })],
    );
  }
}

// turn が completed で台帳 commit された直後に呼ぶ（どの分岐でも必ず 1 回）。
async function markTurnCompleted(client: PoolClient, claim: ClaimedTurn, finishReason: string | null): Promise<void> {
  await client.query(
    `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'runtime_turn_completed', $2)`,
    [claim.sessionId, `Strata turn ${claim.turn} 応答完了（finish=${finishReason ?? 'none'}）`],
  );
}

async function openQuestion(client: PoolClient, sessionId: string, title: string, prompt: string, reason: string, eventSummary: string): Promise<string> {
  const interactionId = randomUUID();
  await client.query(
    // question の失効は answers API が 410 で遮断するため、復帰不能を避ける SLA 長め（72h・EE 指摘 #4）。
    // 失効後の operator 復帰手順は docs/runbook-rollback.md §6。
    `INSERT INTO interaction_requests (id, session_id, kind, title, prompt, options, state, version, expires_at)
     VALUES ($1, $2, 'question', $3, $4, '[]'::jsonb, 'open', 1, NOW() + INTERVAL '3 days')`,
    [interactionId, sessionId, title, prompt],
  );
  await client.query(
    `UPDATE sessions SET state = 'waiting_input', version = version + 1, last_synced_at = NOW()
     WHERE id = $1 AND released_at IS NULL AND state = 'running'`,
    [sessionId],
  );
  await client.query(
    'INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, $2, $3)',
    [sessionId, 'runtime_input_requested', eventSummary],
  );
  await audit(client, RUNTIME_ACTOR, 'strata_input_requested', sessionId, { reason, interactionId });
  return interactionId;
}

async function failTurn(claim: ClaimedTurn, cfg: RuntimeConfig, reason: string, result?: StrataChatResult): Promise<boolean> {
  return withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [claim.sessionId]);
    if (!await settleTurn(client, claim, { state: 'failed', reason, finishReason: result?.finishReason ?? null, usage: result?.usage })) {
      return false; // claim を失った（他 driver が commit 済み）— 結果は破棄
    }
    await recordUsage(client, claim, cfg, { state: 'failed', usage: result?.usage, finishReason: result?.finishReason ?? null });
    const excerpt = truncate(result?.content, PROMPT_CAP);
    const prompt = [
      `Strata turn ${claim.turn} を自動継続できませんでした（reason: ${reason}）。`,
      '人間の回答が登録されるまで自動進行は止まり、回答後に同じ turn を再実行します。',
      excerpt ? `--- Provider 応答末尾（切り詰め） ---\n${excerpt}` : '',
    ].filter(Boolean).join('\n');
    const interactionId = await openQuestion(
      client, claim.sessionId, `Strata turn ${claim.turn} 失敗`, prompt, reason,
      `Strata turn ${claim.turn} 失敗（${reason}）。自動進行を停止し人間の判断を要求`,
    );
    await client.query(
      'UPDATE strata_turns SET interaction_id = $3 WHERE session_id = $1 AND turn = $2 AND claim_token = $4',
      [claim.sessionId, claim.turn, interactionId, claim.token],
    );
    return true;
  });
}

export async function strataTick(cfg: RuntimeConfig = runtimeConfig()): Promise<boolean> {
  if (killSwitchActive()) return false;
  const claim = await claimTurn(cfg);
  if (!claim) return false;
  const messages = await buildTranscript(claim, cfg);
  let result: StrataChatResult;
  try {
    result = await strataChat(cfg, messages, { tools: RUNTIME_TOOLS, toolChoice: 'auto', timeoutMs: cfg.timeoutMs });
  } catch (error) {
    return failTurn(claim, cfg, classifyError(error));
  }
  // テスト専用フック: Provider 応答後・commit 前にハングさせ、強制終了で
  // 台帳が commit されないこと（exactly-once）と再クレーム後の再開を検証する。
  const hangMs = Number(process.env.AGENTSTACK_STRATA_TEST_HANG_AFTER_CALL_MS ?? '0');
  if (hangMs > 0) await new Promise((resolve) => setTimeout(resolve, hangMs));
  if (killSwitchActive()) {
    console.log(`Kill switch active: discard uncommitted turn (session=${claim.sessionId} turn=${claim.turn})`);
    return false; // turn は in_progress のまま → lease 過期後 reclaim
  }
  try {
    return await withTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [claim.sessionId]);
      // commit 開始時に自 claim を FOR UPDATE で再確認（CTO 指摘 #1）。lease takeover が
      // 起きる前に弾き、失効 claim で台帳書き込み（Tool 提案・usage）が COMMIT される
      // 経路を作らない。不一致は throw → ロールバック → failTurn（fence 付きで no-op）。
      const owned = await client.query(
        `SELECT 1 FROM strata_turns WHERE session_id = $1 AND turn = $2 AND state = 'in_progress' AND claim_token = $3 FOR UPDATE`,
        [claim.sessionId, claim.turn, claim.token],
      );
      if (!owned.rowCount) throw new TurnFailure('claim_lost_before_commit', result);
      const live = await client.query(
        `SELECT 1 FROM sessions se JOIN agent_slots sl ON sl.slot_number = se.slot_number
         WHERE se.id = $1 AND se.released_at IS NULL AND sl.enabled AND sl.mode = 'live'`,
        [claim.sessionId],
      );
      if (!live.rowCount) {
        await client.query(
          `UPDATE strata_turns SET state = 'superseded', reason = 'slot_not_live_before_commit', updated_at = NOW()
           WHERE session_id = $1 AND turn = $2 AND state = 'in_progress' AND claim_token = $3`,
          [claim.sessionId, claim.turn, claim.token],
        );
        return true;
      }
      // finish_reason 未観測を 'stop' と仮定しない（CTO 指摘 #3・fail-open 禁止）。
      const finishReason = result.finishReason;
      if (finishReason == null) throw new TurnFailure('finish_reason_none', result);
      const calls = result.toolCalls ?? [];

      if (calls.length > 0) {
        // 1 turn = 1 提案（CTO 指摘 #2）。OpenAI 互換の実終端は並列 tool_calls を返し得るが、
        // 1 件目で session が waiting_approval になるため 2 件目は必ず 409 になる。先頭のみ
        // 提案し、残りは台帳化せず破棄して events に記録する（turn は completed を維持）。
        const call = calls[0];
        const discarded = calls.length - 1;
        const name = call.function?.name;
        if (call.type !== 'function' || name !== 'mock_ticket_update') {
          throw new TurnFailure('unknown_tool_call', result);
        }
        let args: Record<string, unknown>;
        try {
          args = JSON.parse(call.function.arguments) as Record<string, unknown>;
        } catch {
          throw new TurnFailure('invalid_tool_call_arguments', result);
        }
        const settled: Array<{ id: string; type: 'function'; function: { name: string; arguments: string }; proposal_id: string; interaction_id: string }> = [];
        let proposal: ProposalResult;
        try {
          proposal = await proposeToolCallLocked(client, claim.sessionId, { toolName: name, arguments: args }, {
            subjectLabel: 'Strata実行',
            requestedBy: RUNTIME_ACTOR.id,
            extraEvidence: { strataTurn: claim.turn, model: cfg.model },
            source: 'strata_runtime',
          });
        } catch (error) {
          if (error instanceof ApiError) throw new TurnFailure(`tool_rejected_${error.status}`, result);
          throw error;
        }
        if ('rejected' in proposal) {
          // Tool 呼出し上限: turn 自体は発生済み。提案は登録せず人間へquestions。
          if (!await settleTurn(client, claim, { state: 'completed', content: result.content, toolCalls: settled, finishReason, usage: result.usage })) {
            throw new TurnFailure('claim_lost_at_settle', result);
          }
          await recordUsage(client, claim, cfg, { state: 'completed', usage: result.usage, finishReason });
          await markTurnCompleted(client, claim, finishReason);
          await openQuestion(
            client, claim.sessionId, 'Tool呼出し上限到達',
            `定義された Tool 呼出し上限に達し、turn ${claim.turn} の Tool 提案を登録できませんでした。上限見直しの承認か、終了判断をお願いします。`,
            'tool_call_limit_reached',
            `Tool呼出し上限に達し turn ${claim.turn} の提案を保留。人間の判断を要求`,
          );
          return true;
        }
        settled.push({ id: call.id, type: 'function', function: { name, arguments: call.function.arguments }, proposal_id: proposal.toolCallId, interaction_id: proposal.interactionId });
        if (!await settleTurn(client, claim, { state: 'completed', content: result.content, toolCalls: settled, finishReason, usage: result.usage, interactionId: proposal.interactionId })) {
          throw new TurnFailure('claim_lost_at_settle', result);
        }
        await recordUsage(client, claim, cfg, { state: 'completed', usage: result.usage, finishReason });
        await markTurnCompleted(client, claim, finishReason);
        await client.query(
          `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'runtime_tool_proposed', $2)`,
          [claim.sessionId, `Strata turn ${claim.turn} が Tool 提案 1 件を台帳化。人間の承認待ち`],
        );
        if (discarded > 0) {
          await client.query(
            `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'runtime_tool_calls_discarded', $2)`,
            [claim.sessionId, `Strata turn ${claim.turn} の同一応答に並列 Tool 呼出しが ${discarded} 件含まれていたため破棄（1 turn 1 提案）。人間の回答で次 turn を指示`,],
          );
        }
        return true;
      }

      if (finishReason !== 'stop') {
        throw new TurnFailure(`finish_reason_${finishReason}`, result);
      }
      const content = result.content ?? '';
      if (!content.trim()) throw new TurnFailure('empty_response', result);
      const wantsComplete = content.includes(COMPLETE_SENTINEL);
      if (!await settleTurn(client, claim, { state: 'completed', content, finishReason, usage: result.usage })) return false;
      await recordUsage(client, claim, cfg, { state: 'completed', usage: result.usage, finishReason });
      await markTurnCompleted(client, claim, finishReason);

      if (wantsComplete) {
        const unreconciled = await client.query(
          `SELECT COUNT(*)::int AS count FROM tool_calls WHERE session_id = $1 AND state IN ('approved', 'executing', 'outcome_unknown')`,
          [claim.sessionId],
        );
        if (unreconciled.rows[0].count > 0) {
          await openQuestion(
            client, claim.sessionId, `Strata turn ${claim.turn} の終了宣言を保留`,
            `${COMPLETE_SENTINEL} が出力されましたが、未照合の Tool が ${unreconciled.rows[0].count} 件あります（承認済み・実行中・結果不明）。Tool 台帳の照合完了後、人間の承認で再開してください。`,
            'complete_blocked_tools',
            `Strata turn ${claim.turn} の ${COMPLETE_SENTINEL} を保留（未照合 Tool ${unreconciled.rows[0].count} 件）。枠を保持`,
          );
          return true;
        }
        const openInt = await client.query(
          `SELECT COUNT(*)::int AS count FROM interaction_requests WHERE session_id = $1 AND state = 'open'`,
          [claim.sessionId],
        );
        if (openInt.rows[0].count > 0) {
          await openQuestion(
            client, claim.sessionId, `Strata turn ${claim.turn} の終了宣言を保留`,
            `${COMPLETE_SENTINEL} が出力されましたが、未回答の人間承認・質問が ${openInt.rows[0].count} 件あります。モックの終了 API は未回答 interaction を cancel して完了しますが、driver は provider 応答だけで人間の判断材料を一方的に消せないため、人間側の応答完了後に再開してください。`,
            'complete_blocked_interaction',
            `Strata turn ${claim.turn} の ${COMPLETE_SENTINEL} を保留（未回答 interaction ${openInt.rows[0].count} 件）。枠を保持`,
          );
          return true;
        }
        const sessionRow = await client.query(
          `UPDATE sessions SET state = 'cancel_requested', version = version + 1, last_synced_at = NOW()
           WHERE id = $1 AND released_at IS NULL AND state = 'running' RETURNING task_id`,
          [claim.sessionId],
        );
        if (!sessionRow.rowCount) {
          // provider 応答中に session が running を離れた（例: 稼働上限 warning で
          // waiting_input）。complete_session を積まないのに終了要求イベントだけ残すと
          // 台帳が実態なしの終了要求で汚れるため、イベントは書かず人間へ問う（CTO 指摘 #5）。
          await openQuestion(
            client, claim.sessionId, `Strata turn ${claim.turn} の終了宣言を保留`,
            `${COMPLETE_SENTINEL} が出力されましたが、session が running を離れたため終了コマンドを積めませんでした。現在の session 状態を確認し、再実行か終了判断を人間の回答で指示してください。`,
            'complete_blocked_state',
            `Strata turn ${claim.turn} の ${COMPLETE_SENTINEL} を保留（session が running でない）。人間の判断を要求`,
          );
          return true;
        }
        await client.query(
          `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'runtime_complete_requested', $2)`,
          [claim.sessionId, `Strata 実行が ${COMPLETE_SENTINEL} を出力し終了を要求（枠解放はワーカーの照合完了後）`],
        );
        const payload = JSON.stringify({ source: 'strata_runtime', turn: claim.turn });
        const commandId = randomUUID();
        await client.query(
          `INSERT INTO commands (id, session_id, task_id, command_type, payload, payload_hash, idempotency_key, actor_id, state)
           VALUES ($1, $2, $3, 'complete_session', $4::jsonb, $5, $6, $7, 'pending')`,
          [commandId, claim.sessionId, sessionRow.rows[0].task_id, payload, hashPayload(payload), `strata-complete:${claim.sessionId}:${claim.turn}`, RUNTIME_ACTOR.id],
        );
        await client.query('INSERT INTO outbox (command_id) VALUES ($1)', [commandId]);
        await audit(client, RUNTIME_ACTOR, 'strata_completion_requested', claim.sessionId, { turn: claim.turn, commandId });
        return true;
      }
      return true;
    });
  } catch (error) {
    if (error instanceof TurnFailure) return failTurn(claim, cfg, error.reason, error.result);
    throw error;
  }
}

// turn 上限に達したのに終了宣言が無いセッションを人間へエスカレーションする
// （課金暴走ガード。claimTurn の HAVING と組み合わせて自動進行を止める）。
export async function enforceTurnLimit(cfg: RuntimeConfig): Promise<number> {
  return withTransaction(async (client) => {
    const capped = await client.query(
      `SELECT se.id AS session_id
       FROM sessions se
       JOIN agent_slots sl ON sl.slot_number = se.slot_number
       JOIN strata_turns t ON t.session_id = se.id
       WHERE se.released_at IS NULL AND se.state = 'running'
         AND sl.enabled AND sl.provider = 'strata_onprem' AND sl.mode = 'live'
         AND t.state IN ('completed', 'failed', 'superseded')
       GROUP BY se.id
       HAVING COUNT(*) >= $1`,
      [cfg.maxTurns],
    );
    let opened = 0;
    for (const row of capped.rows) {
      // session 行を取ってから個別ロック（GROUP BY + FOR UPDATE は Postgres 不可）。
      const lock = await client.query(
        `SELECT 1 FROM sessions WHERE id = $1 AND state = 'running' AND released_at IS NULL FOR UPDATE SKIP LOCKED`,
        [row.session_id],
      );
      if (!lock.rowCount) continue;
      const openQ = await client.query(
        `SELECT 1 FROM interaction_requests WHERE session_id = $1 AND kind = 'question' AND title LIKE 'turn上限%' AND state IN ('open', 'responding') LIMIT 1`,
        [row.session_id],
      );
      if (openQ.rowCount) continue;
      await openQuestion(
        client, row.session_id, `turn上限到達（${cfg.maxTurns} turn）`,
        `Strata の turn が上限 ${cfg.maxTurns} に達したため自動進行を停止します。終了宣言（${COMPLETE_SENTINEL}）が無いまま上限に到達しました。人間の指示を回答してください。`,
        'turn_limit_reached',
        `turn上限 ${cfg.maxTurns} に到達。自動進行を停止し人間の判断を要求`,
      );
      opened += 1;
    }
    return opened;
  });
}

async function main() {
  await ensureDatabase();
  const cfg = runtimeConfig();
  // fail-fast: Provider 疎通（モデル一覧）を driver 起動時に一度だけ確認する。
  const models = await strataModels(cfg);
  console.log(`Strata runtime driver: models=${models.join(',')}`);
  const healthServer = createServer((request, response) => {
    if (request.url !== '/health') {
      response.writeHead(404).end();
      return;
    }
    const killed = killSwitchActive();
    response.writeHead(200, { 'Content-Type': 'application/json' })
      .end(`{"running":${killed ? '"claiming_halted"' : 'true'},"killSwitch":${killed},"mode":"strata_runtime"}`);
  });
  healthServer.listen(Number(process.env.STRATA_HEALTH_PORT ?? 3102), '127.0.0.1');
  console.log(`Strata runtime driver is running (model=${cfg.model}, maxTurns=${cfg.maxTurns}, timeoutMs=${cfg.timeoutMs})`);
  let running = true;
  let wasKilled = false;
  process.on('SIGINT', () => { running = false; });
  process.on('SIGTERM', () => { running = false; });

  while (running) {
    try {
      if (killSwitchActive()) {
        if (!wasKilled) console.log('Kill switch active: strata claiming halted');
        wasKilled = true;
        await new Promise((resolve) => setTimeout(resolve, 1000));
        continue;
      }
      if (wasKilled) { console.log('Kill switch released: resuming strata claim'); wasKilled = false; }
      const workedTurn = await strataTick(cfg);
      const workedWorker = await processOne();
      await enforceUsageLimits();
      await enforceTurnLimit(cfg);
      if (!workedTurn && !workedWorker) await new Promise((resolve) => setTimeout(resolve, 300));
    } catch (error) {
      console.error('Strata runtime tick failed', error);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  await new Promise<void>((resolve, reject) => {
    healthServer.close((error) => error ? reject(error) : resolve());
  });
  await pool.end();
}

// import 即実行を避けたい利用（drill スクリプト等）は strataTick/enforceTurnLimit を
// 呼ぶため、エントリポイントは argv 直下でのみ起動する。
if (process.env.AGENTSTACK_STRATA_DRIVER_MAIN !== 'false') {
  main().catch(async (error: unknown) => {
    console.error('Strata runtime driver stopped', error);
    await pool.end().catch(() => undefined);
    process.exitCode = 1;
  });
}
