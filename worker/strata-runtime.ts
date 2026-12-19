// Issue #40（PH10/M3・G3 実ランタイムゲート）: Strata on-prem live 枠の実行 driver。
//
// 設計契約（CTO 助言反映）:
//  - turn は「2 段 claim」: (1) turn 行に lease + claim_token を付けて取得 →
//    (2) Provider 呼び出し → (3) token fence 付き commit。Provider 呼び出しを DB
//    トランザクション（session advisory lock）内に置かない（長時間ロックで worker を
//    止めないため）。lease 過期の in_progress は AUTO_RECLAIM=read 時かつ read effect
//    のみ自動再クレーム。それ以外は人間判断待ち（runtime_lease_expired_awaiting_human）。
//  - Tool は必ず人間の承認を経由（proposeToolCallLocked 経由）。driver は
//    decisions を絶対に自動承認しない。1 turn あたり提案は 1 件のみ: 同一応答に
//    並列 tool_calls が含まれても先頭のみ提案し、残りは台帳化せず events に記録。
//  - finish_reason が未観測の応答は 'stop' と仮定せず turn 失敗（fail-open 禁止）。
//  - commit 開始時の fence は §5.1 の epoch 条件（state='in_progress' AND
//    lease_epoch=$e AND lease_until > clock_timestamp() FOR UPDATE）。失効・takeover 済みなら
//    throw でロールバックし、別 txn に runtime_commit_rejected を 1 行だけ残す（INV-1/INV-3）。
//  - Provider 応答中に session が running でなくなった場合、[COMPLETE] でも
//    complete_session を積まず人間へ問う（未回答 interaction 同様の fail-closed）。
//  - 起動時検証（設計 §8 数式 1〜5）: 0 < L×1000 ≤ 3600000 / 4H ≤ L×1000 /
//    C ≥ L×1000 / C ≥ 4×TIMEOUT+30000（テストフックゲート時のみ C > TIMEOUT に緩和）/
//    TICK ≥ C+30000。加えて §9 のテストフック・ゲート検証（ゲート無し env は起動拒否）。
//  - [COMPLETE] sentinel は finish_reason=stop かつ tool_calls 無しでのみ有効。
//    Tool 未照合（approved/executing/outcome_unknown）があれば終了せず人間へ問う。
//  - turn 失敗時は session を waiting_input にして自動進行を止める。同じ turn を
//    再実行できるが、人間が質問に回答するまで claim されない（自動再試行しない）。
//  - kill switch: claim 前・commit 前にチェック。commit 前の結果は破棄し turn は
//    in_progress のまま。自動復帰は AUTO_RECLAIM=read の read effect 過期分のみで、
//    既定 off では復旧しない（runtime_lease_expired_awaiting_human を立てて人間待ち）。
//    台帳は commit 時のみ（exactly-once）。
//  - usage は観測値のみ台帳化（Provider が usage を返さない場合は行を作らない）。
//
// live 枠の outbox 処理（承認済み Tool 実行・終了コマンド）も本 driver が
// processOne() を呼んで前進させる（worker/index.ts は mock 枠担当のまま）。
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import type { PoolClient } from 'pg';
import { strataChat, strataModels, type StrataChatResult, type StrataMessage, type StrataToolSpec } from '../src/contracts/strata-client';
import { proposeToolCallLocked, type ProposalResult } from '../src/domain/tool-proposal';
import { ApiError, audit, hashPayload } from '../src/server/api';
import { ensureDatabase, workerQuery, withWorkerTransaction, workerPool } from '../src/server/db';
import { parseStoredSettings, requireStoredTimeoutMs, type StrataEnvSettings } from '../src/server/admin-settings';
import { resolveStartupAccessClientSecret, resolveStartupApiKey, secretBackendFromEnv } from '../src/server/secret-backend';
import { ensureAuthSecrets } from '../src/server/auth-secrets';
import { assertTestHooksAllowed, enabledHookNames, hookMs, hookValue, testHooksEnabled } from '../src/server/test-hooks';
import { killSwitchHalted } from '../src/server/kill-switch';
import { enforceBudgetLimits, enforceUsageLimits, processOne } from './process';

const RUNTIME_ACTOR = { id: 'strata-runtime', role: 'system' } as const;
const COMPLETE_SENTINEL = '[COMPLETE]';
const CONTENT_CAP = 8000;
const PROMPT_CAP = 400;

export type RuntimeConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  // Cloudflare Access サービス トークン（Issue #40 決定①）。未設定時は空文字（従来動作）。
  accessClientId: string;
  accessClientSecret: string;
  timeoutMs: number;
  maxTurns: number;
  // lease 幅（拡張単位）。Tier0 は heartbeat なしなので claim 時点で確定（fail-closed）。
  leaseSeconds: number;
  heartbeatMs: number;
  attemptDeadlineMs: number;
  tickDeadlineMs: number;
  autoReclaim: 'off' | 'read';
};

// Issue #94（PO 指示）: dbSettings（admin_settings テーブルの値、DB→env 上書き）を
// 受け取る。キー単位で DB 値が env を上書きする。省略時は従来動作（env のみ）。
export function runtimeConfig(env: NodeJS.ProcessEnv = process.env, dbSettings: StrataEnvSettings = {}): RuntimeConfig {
  const baseUrl = (dbSettings.baseUrl ?? env.AGENTSTACK_STRATA_BASE_URL ?? '').trim();
  const apiKey = (dbSettings.apiKey ?? env.AGENTSTACK_STRATA_API_KEY ?? '').trim();
  const model = (dbSettings.model ?? env.AGENTSTACK_STRATA_MODEL ?? '').trim();
  if (!baseUrl || !apiKey || !model) {
    throw new Error('AGENTSTACK_STRATA_BASE_URL, AGENTSTACK_STRATA_API_KEY and AGENTSTACK_STRATA_MODEL are required for the Strata runtime driver');
  }
  // Issue #40 決定①: サービス トークンは両方設定か両方未設定のみ許可（片方のみは fail-closed）。
  const accessClientId = (dbSettings.accessClientId ?? env.AGENTSTACK_STRATA_ACCESS_CLIENT_ID ?? '').trim();
  const accessClientSecret = (dbSettings.accessClientSecret ?? env.AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET ?? '').trim();
  if (Boolean(accessClientId) !== Boolean(accessClientSecret)) {
    throw new Error('AGENTSTACK_STRATA_ACCESS_CLIENT_ID and AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET must be set together');
  }
  const int = (name: string, fallback: number) => {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
    return value;
  };
  const autoReclaimRaw = (env.AGENTSTACK_STRATA_AUTO_RECLAIM ?? 'off').trim();
  const autoReclaim = autoReclaimRaw === '' ? 'off' : autoReclaimRaw;
  if (autoReclaim !== 'off' && autoReclaim !== 'read') {
    throw new Error('AGENTSTACK_STRATA_AUTO_RECLAIM must be one of: off, read (invalid value rejected at startup, §7)');
  }
  const config = {
    baseUrl,
    apiKey,
    model,
    accessClientId,
    accessClientSecret,
    // Issue #94: タイムアウトも DB 値が env を上書き（env は従来どおり整数検証を通す）。
    timeoutMs: dbSettings.timeoutMs ?? int('AGENTSTACK_STRATA_TIMEOUT_MS', 30_000),
    maxTurns: int('AGENTSTACK_STRATA_MAX_TURNS', 8),
    leaseSeconds: int('AGENTSTACK_STRATA_LEASE_SECONDS', 40),
    heartbeatMs: int('AGENTSTACK_STRATA_HEARTBEAT_MS', 10_000),
    attemptDeadlineMs: int('AGENTSTACK_STRATA_ATTEMPT_DEADLINE_MS', 150_000),
    tickDeadlineMs: int('AGENTSTACK_STRATA_TICK_DEADLINE_MS', 180_000),
    autoReclaim: autoReclaim as 'off' | 'read',
  };
  // §9 (B5): テストフック env / ゲート検証（Strata BASE_URL は loopback のみ許可）。
  assertTestHooksAllowed(env, config.baseUrl);
  // 設計 §8 数式 1〜5（fail-fast: 応答中の lease 過期による Provider 二重叩きを構造的に防ぐ）。
  const leaseMs = config.leaseSeconds * 1000;
  if (!(leaseMs > 0 && leaseMs <= 3_600_000)) {
    throw new Error(`§8-1 violated: need 0 < LEASE_SECONDS×1000 <= 3600000 (got ${leaseMs})`);
  }
  if (!(config.heartbeatMs > 0 && 4 * config.heartbeatMs <= leaseMs)) {
    throw new Error(`§8-2 violated: need 4×HEARTBEAT_MS <= LEASE_SECONDS×1000 (4×${config.heartbeatMs} vs ${leaseMs})`);
  }
  if (!(config.attemptDeadlineMs >= leaseMs)) {
    throw new Error(`§8-3 violated: need ATTEMPT_DEADLINE_MS >= LEASE_SECONDS×1000 (${config.attemptDeadlineMs} vs ${leaseMs})`);
  }
  if (testHooksEnabled(env)) {
    // drill の縮小次元では数式 4 を C > provider timeout のみに緩和（数式 5 は緩和しない）。
    if (!(config.timeoutMs < config.attemptDeadlineMs)) {
      throw new Error(`§8-4(relaxed) violated: need TIMEOUT_MS < ATTEMPT_DEADLINE_MS (${config.timeoutMs} vs ${config.attemptDeadlineMs})`);
    }
  } else if (!(config.attemptDeadlineMs >= 4 * config.timeoutMs + 30_000)) {
    throw new Error(`§8-4 violated: need ATTEMPT_DEADLINE_MS >= 4×TIMEOUT_MS+30000 (${config.attemptDeadlineMs} vs ${4 * config.timeoutMs + 30_000})`);
  }
  if (!(config.tickDeadlineMs >= config.attemptDeadlineMs + 30_000)) {
    throw new Error(`§8-5 violated: need TICK_DEADLINE_MS >= ATTEMPT_DEADLINE_MS+30000 (${config.tickDeadlineMs} vs ${config.attemptDeadlineMs + 30_000})`);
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

type ClaimedTurn = { sessionId: string; turn: number; token: string; epoch: number };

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

// §5.1 commit fence 失効。failTurn に流すと epoch fence が通って turn を failed に
// 確定してしまうため（FI-E01 は in_progress 維持を要求）、専用の非失敗として扱う。
// commit と failTurn の両方が同じフェンス（epoch + lease 有効性）を通す（§5.1 / 受け入れ b）。
// lease 失効済み zombie driver の settle / usage / Provider 発 interaction 作成を許さない。
class CommitFenceRejected extends Error {
  constructor() {
    super('commit fence rejected (lease_epoch / lease_until mismatch)');
  }
}

async function assertCommitFence(client: PoolClient, claim: ClaimedTurn): Promise<void> {
  const fenced = await client.query(
    `SELECT 1 FROM strata_turns WHERE session_id=$1 AND turn=$2 AND state='in_progress'
       AND lease_epoch=$3 AND lease_until > clock_timestamp() FOR UPDATE`,
    [claim.sessionId, claim.turn, claim.epoch],
  );
  if (!fenced.rowCount) throw new CommitFenceRejected();
}

// commit 失敗時の台帳痕跡（別 txn）の共通ヘルパー。元 txn は ROLLBACK 済みで増分ゼロ。
// Provider を実際に叩いた後の唯一の痕跡なので、失敗時は 1 回再試行し、最終失敗は
// console.error で判別可能にする（EE 指摘: 握りつぶしで課金の証跡が消える事故防止）。
// 同一 (session, event_type, summary) の重複行は dedup で防ぐ
// （COMMIT 成功・応答前に接続断 → リトライで 2 行化。件数=実行回数を守らせる・EE R2 minor）。
async function recordBoundedLedgerEvent(opts: {
  sessionId: string;
  eventType: string;
  summary: string;
  criticalMessage: string;
  context: Record<string, unknown>;
}): Promise<void> {
  const insert = () => withWorkerTransaction(async (client) => {
    await client.query(
      `INSERT INTO session_events (session_id, event_type, summary)
       SELECT $1, $2, $3
        WHERE NOT EXISTS (
          SELECT 1 FROM session_events e
           WHERE e.session_id = $1
             AND e.event_type = $2
             AND e.summary = $3
        )`,
      [opts.sessionId, opts.eventType, opts.summary],
    );
  });
  try {
    await insert();
  } catch (firstError) {
    try {
      await insert();
    } catch (error) {
      console.error(opts.criticalMessage, { ...opts.context, firstError, error });
    }
  }
}

// usage_records には書かない: 正当 owner が commit 済みケースで二重計上になるため。
// Tier1 の execution_attempts が本来の受け皿。
function usageNoteOf(result?: StrataChatResult): string {
  return result?.usage
    ? `。観測 usage prompt=${result.usage.prompt_tokens ?? '?'}/completion=${result.usage.completion_tokens ?? '?'}（台帳未計上）`
    : '';
}

async function recordCommitRejected(claim: ClaimedTurn, result?: StrataChatResult): Promise<false> {
  console.error(`Commit fence rejected (session=${claim.sessionId} turn=${claim.turn} epoch=${claim.epoch})`);
  await recordBoundedLedgerEvent({
    sessionId: claim.sessionId,
    eventType: 'runtime_commit_rejected',
    summary:
      `turn ${claim.turn} epoch ${claim.epoch} の commit を fence で拒否（lease 過期または takeover）。台帳増分ゼロ${usageNoteOf(result)}`,
    criticalMessage: 'CRITICAL: runtime_commit_rejected の台帳書込みに 2 回失敗（Provider 支出の台帳痕跡が欠落）',
    context: { session: claim.sessionId, turn: claim.turn, epoch: claim.epoch },
  });
  return false;
}

// EE R5 major: Provider 応答確定後（課金発生済み）の txn が DB エラー
// （lock_timeout 55P03 / statement_timeout 57014 / Postgres 再起動等）で死ぬと、
// これまで stderr だけで台帳に痕跡がなかった（watchdog exit(1) も同様）。「Provider を
// 実行したのに台帳が空」を運用側が疑うしかない事故を避けるため、有界に 1 行
// （観測 usage 付き）残してから再 throw する（自動再試行はしない — loop の backoff に委ねる）。
// EE R6 major: failTurn txn が死ぬ経路も同じ被害型のため phase で両経路をカバーする。
// EE R6 major: COMMIT は ACK 喪失（in-doubt）であり得るので増分は「未確認」と正直に書く。
async function recordCommitDbError(
  claim: ClaimedTurn,
  result: StrataChatResult | undefined,
  error: unknown,
  phase: 'commit' | 'failTurn' = 'commit',
): Promise<void> {
  const rawCode = (error as { code?: string } | undefined)?.code;
  const code = rawCode ?? 'unknown';
  // EE R6 minor: SQLSTATE は英数字 5 文字。それ以外（ECONNRESET・JS バグ・プール例外）は
  // DB 由来でない可能性がある。運用が DB だけ疑って実バグを見落とさないよう明記する。
  const nonDbNote = rawCode !== undefined && /^[0-9A-Za-z]{5}$/.test(rawCode) ? '' : '（code は SQLSTATE 以外 — DB 由来でない可能性あり）';
  const label = phase === 'commit' ? 'commit txn' : 'failTurn txn';
  const eventType = phase === 'commit' ? 'runtime_commit_db_error' : 'runtime_fail_turn_db_error';
  console.error(`${label} DB error (session=${claim.sessionId} turn=${claim.turn} epoch=${claim.epoch} code=${code})`);
  await recordBoundedLedgerEvent({
    sessionId: claim.sessionId,
    eventType,
    summary:
      `turn ${claim.turn} epoch ${claim.epoch}: ${label} がエラー（code ${code}）で失敗${nonDbNote}。台帳増分未確認（COMMIT 応答喪失の可能性あり — runbook の診断 SQL で strata_turns/usage_records を確認）${usageNoteOf(result)}`,
    criticalMessage: `CRITICAL: ${eventType} の台帳書込みに 2 回失敗（Provider 支出の台帳痕跡が欠落）`,
    context: { session: claim.sessionId, turn: claim.turn, epoch: claim.epoch, code },
  });
}

// EE 指摘 major 対応: AUTO_RECLAIM=off（既定）または cap 到達で自動復帰不能な lease 過期
// in_progress は、session が無言のまま停止する（fail-closed 自体は仕様）。fail-closed を
// 維持したまま「沈黙」だけ消すため、(turn, epoch) あたり 1 回 session_events に公告する。
// summary 重複排除で再実行安全（同一 tick 連続呼び出し・driver 複数でも 1 行に収束）。
export async function announceLeaseExpiryAwaitingHuman(autoReclaim: RuntimeConfig['autoReclaim']): Promise<number> {
  return withWorkerTransaction(async (client) => {
    const result = await client.query(
      `WITH expired AS (
         SELECT t.session_id,
                'turn ' || t.turn || ' epoch ' || t.lease_epoch ||
                ': lease 過期で自動復帰不可（AUTO_RECLAIM=' || $1 || '）。自動継続せず人間判断待ち（runbook-rollback.md の診断 SQL・暫定 abandon 手順参照。ops abandon コマンドは未実装）' AS summary
           FROM strata_turns t
          WHERE t.state = 'in_progress' AND t.lease_until < clock_timestamp()
            -- 自動復帰可否は turn cap だけでなく session cap も見る（候補クエリ・reclaim UPDATE
            -- と同一条件。session 合計が cap なら reclaim_count が残っていても復帰不能 → announce
            -- しないと完全沈黙 stall・EE R3 major）。
            AND NOT ($1 = 'read' AND t.effect_class = 'read' AND t.reclaim_count < $2
                     AND (SELECT COALESCE(SUM(t2.reclaim_count), 0) FROM strata_turns t2
                           WHERE t2.session_id = t.session_id) < $3)
            -- 人間待ちキューは稼働中 session のものだけ（enforceTurnLimit と同一基準）。
            -- release 済み session の孤児 turn を announce すると対応キューがノイズで埋まり、
            -- 本物が押し出される（EE R2 minor-2）。
            AND EXISTS (
              SELECT 1 FROM sessions s
               WHERE s.id = t.session_id AND s.released_at IS NULL AND s.state = 'running'
            )
       )
       INSERT INTO session_events (session_id, event_type, summary)
       SELECT x.session_id, 'runtime_lease_expired_awaiting_human', x.summary
         FROM expired x
        WHERE NOT EXISTS (
          SELECT 1 FROM session_events e
           WHERE e.session_id = x.session_id
             AND e.event_type = 'runtime_lease_expired_awaiting_human'
             AND e.summary = x.summary
        )`,
      [autoReclaim, RECLAIM_CAP_TURN, RECLAIM_CAP_SESSION],
    );
    return result.rowCount ?? 0;
  });
}

// stage 1: クレーム（設計 §5.1/§5.2）。候補選定はロックなしの純集計クエリ、lease の
// 実行時刻判定は DB 時計のみ（INV-5）。Provider 呼び出しはどの txn にも入れない。
export const RECLAIM_CAP_TURN = 2;    // 1 turn の reclaim 上限（§5.2。drill の FI-E02a と同値）
export const RECLAIM_CAP_SESSION = 4; // 1 session の reclaim 合計上限（§5.2）

// lease を握っている主体（診断用・EE 指摘 minor）。クラッシュプロセスの特定に使う。
export const LEASE_OWNER = `${hostname()}:${process.pid}:${randomUUID()}`;

// §5.1 候補クエリの正典テキスト。drill（lease-fencing-check.ts）が ground truth として
// 同一文を実行する（写しによる退行見逃し防止・EE 指摘 minor）。claimTurn は末尾に
// LIMIT 1 を付して使う。$1=maxTurns $2=autoReclaim $3=RECLAIM_CAP_TURN $4=RECLAIM_CAP_SESSION
export const LEASE_CANDIDATE_SQL = `SELECT se.id AS session_id, COALESCE(MAX(t.turn), 0) + 1 AS next_turn,
        MAX(t.turn)  FILTER (WHERE t.state NOT IN ('completed', 'abandoned')) AS open_turn,
        MAX(t.state) FILTER (WHERE t.state NOT IN ('completed', 'abandoned')) AS open_state
   FROM sessions se JOIN agent_slots sl ON sl.slot_number = se.slot_number
   LEFT JOIN strata_turns t ON t.session_id = se.id
  WHERE se.released_at IS NULL AND se.state = 'running'
    AND sl.enabled AND sl.provider = 'strata_onprem' AND sl.mode = 'live'
  GROUP BY se.id
 HAVING COUNT(*) FILTER (WHERE t.state IN ('completed', 'failed', 'superseded', 'abandoned')) < $1
    AND COUNT(*) FILTER (WHERE t.state = 'in_doubt') = 0
    AND COUNT(*) FILTER (WHERE t.state = 'in_progress' AND NOT (
          $2 = 'read' AND t.effect_class = 'read'
          AND t.lease_until < clock_timestamp() AND t.reclaim_count < $3)) = 0
    AND (COUNT(*) FILTER (WHERE t.state = 'in_progress') = 0
         OR COALESCE(SUM(t.reclaim_count), 0) < $4)
  ORDER BY MIN(se.started_at)`;

// §5.2 reclaim UPDATE の正典テキスト（drill の FI-E02a sub-2 が同一文を直接実行する）。
// $1=session $2=turn $3=token $4=leaseSecs $5=deadlineSecs $6=capTurn $7=capSession $8=leaseOwner
export const LEASE_RECLAIM_SQL = `UPDATE strata_turns SET lease_epoch = lease_epoch + 1, claim_token = $3, claimed_at = clock_timestamp(),
        heartbeat_at = clock_timestamp(), lease_until = clock_timestamp() + make_interval(secs => $4::double precision),
        attempt_deadline = clock_timestamp() + make_interval(secs => $5), reclaim_count = reclaim_count + 1,
        lease_owner = $8, updated_at = clock_timestamp()
  WHERE session_id = $1 AND turn = $2 AND state = 'in_progress' AND effect_class = 'read'
    AND lease_until < clock_timestamp() AND reclaim_count < $6
    AND (SELECT COALESCE(SUM(reclaim_count), 0) FROM strata_turns WHERE session_id = $1) < $7
  RETURNING lease_epoch`;

class SlotNotLiveAbort extends Error {
  constructor(readonly sessionId: string, readonly turn: number) {
    super(`slot not live at claim: ${sessionId} turn ${turn}`);
  }
}

async function claimTurn(cfg: RuntimeConfig): Promise<ClaimedTurn | null> {
  const candidate = await workerQuery(
    `${LEASE_CANDIDATE_SQL} LIMIT 1`,
    [cfg.maxTurns, cfg.autoReclaim, RECLAIM_CAP_TURN, RECLAIM_CAP_SESSION],
  );
  if (!candidate.rowCount) return null;
  const row = candidate.rows[0] as {
    session_id: string;
    open_state: string | null;
    open_turn: string | number | null;
    next_turn: string | number;
  };
  const sessionId: string = row.session_id;
  const openState = (row.open_state ?? null) as string | null;
  const targetTurn = Number(row.open_turn ?? row.next_turn);

  // FI-C01b: 候補確定〜claim txn の間の割り込み窓（テストフックゲート時のみ発火）。
  const afterCandidateMs = hookMs('AGENTSTACK_STRATA_TEST_HANG_AFTER_CANDIDATE_MS');
  if (afterCandidateMs > 0) {
    console.log('lease-drill:after-candidate');
    await new Promise((resolve) => setTimeout(resolve, afterCandidateMs));
  }

  const branch = openState === null ? 'new' : openState === 'in_progress' ? 'reclaim' : 'retry';
  try {
    return await withWorkerTransaction(async (client) => {
      // session あたり同時に 1 driver（§5.1）。FI-T01 のハングはこの advisory lock 保持中。
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [sessionId]);
      const inClaimMs = hookMs('AGENTSTACK_STRATA_TEST_HANG_IN_CLAIM_MS');
      if (inClaimMs > 0) await new Promise((resolve) => setTimeout(resolve, inClaimMs));
      const token = randomUUID();
      const leaseSecs = cfg.leaseSeconds;
      const deadlineSecs = cfg.attemptDeadlineMs / 1000;
      let epoch: number;
      if (branch === 'new') {
        const inserted = await client.query(
          `INSERT INTO strata_turns (id, session_id, turn, state, claim_token, lease_epoch, claimed_at, lease_seconds,
                                     heartbeat_at, lease_until, attempt_deadline, effect_class, model, lease_owner)
           VALUES ($6, $1, $2, 'in_progress', $3, 1, clock_timestamp(), $4,
                   clock_timestamp(), clock_timestamp() + make_interval(secs => $8::double precision),
                   clock_timestamp() + make_interval(secs => $5), 'read', $7, $9)
           ON CONFLICT (session_id, turn) DO NOTHING RETURNING lease_epoch`,
          [sessionId, targetTurn, token, leaseSecs, deadlineSecs, `${sessionId}:${targetTurn}`, cfg.model, leaseSecs, LEASE_OWNER],
        );
        if (!inserted.rowCount) return null; // 競合: 別 driver が先に作成（次 tick でやり直し）
        epoch = Number(inserted.rows[0].lease_epoch);
      } else if (branch === 'reclaim') {
        // §5.2: read effect の lease 過期分のみ reclaim 可（DB 時計判定）。0 行は競合
        // takeover — リトライせず Provider を二度叩かない（FI-C01b）。
        const reclaimed = await client.query(
          LEASE_RECLAIM_SQL,
          [sessionId, targetTurn, token, leaseSecs, deadlineSecs, RECLAIM_CAP_TURN, RECLAIM_CAP_SESSION, LEASE_OWNER],
        );
        if (!reclaimed.rowCount) return null;
        epoch = Number(reclaimed.rows[0].lease_epoch);
        await client.query(
          `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'runtime_turn_reclaimed', $2)`,
          [sessionId, `turn ${targetTurn} を reclaim（lease 過期、epoch ${epoch}）`],
        );
      } else {
        // failed/superseded の再実行（§5.5 末尾相当）。前回実行は完結しているため
        // reclaim_count は増やさない。
        const retried = await client.query(
          `UPDATE strata_turns SET state = 'in_progress', lease_epoch = lease_epoch + 1, claim_token = $3, claimed_at = clock_timestamp(),
                  heartbeat_at = clock_timestamp(), lease_until = clock_timestamp() + make_interval(secs => $4::double precision),
                  attempt_deadline = clock_timestamp() + make_interval(secs => $5), lease_owner = $6, updated_at = clock_timestamp()
            WHERE session_id = $1 AND turn = $2 AND state IN ('failed', 'superseded')
            RETURNING lease_epoch`,
          [sessionId, targetTurn, token, leaseSecs, deadlineSecs, LEASE_OWNER],
        );
        if (!retried.rowCount) return null;
        epoch = Number(retried.rows[0].lease_epoch);
        await client.query(
          `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'runtime_turn_reclaimed', $2)`,
          [sessionId, `turn ${targetTurn} を reclaim（前回の state: ${openState}）`],
        );
      }
      // 取得直後に枠の状態が変わっていたら即放弃（fail-closed: ROLLBACK のみ。ログは別 txn）。
      const stillLive = await client.query(
        `SELECT 1 FROM sessions se JOIN agent_slots sl ON sl.slot_number = se.slot_number
         WHERE se.id = $1 AND se.state = 'running' AND se.released_at IS NULL AND sl.enabled AND sl.mode = 'live'`,
        [sessionId],
      );
      if (!stillLive.rowCount) throw new SlotNotLiveAbort(sessionId, targetTurn);
      return { sessionId, turn: targetTurn, token, epoch };
    });
  } catch (error) {
    if (error instanceof SlotNotLiveAbort) {
      // claim は ROLLBACK 済み。監査イベントだけ独立 txn で残す（§5.1 の fail-closed 記録）。
      await withWorkerTransaction(async (client) => {
        await client.query(
          `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'runtime_claim_aborted_slot_not_live', $2)`,
          [error.sessionId, `turn ${error.turn} の claim 直前に枠が live でなくなったため abort（claim ROLLBACK）`],
        );
      }).catch(() => undefined);
      return null;
    }
    throw error; // FI-T01: lock_timeout(55P03) 等は握りつぶさず呼び出し元へ（bounded error）
  }
}


async function buildTranscript(claim: ClaimedTurn, cfg: RuntimeConfig): Promise<StrataMessage[]> {
  const head = await workerQuery(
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

  const history = await workerQuery(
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
        const tc = await workerQuery('SELECT state, result FROM tool_calls WHERE id = $1', [call.proposal_id]);
        if (tc.rowCount) outcome = `${tc.rows[0].state} ${JSON.stringify(tc.rows[0].result ?? {})}`;
      }
      messages.push({ role: 'user', content: `[Tool結果] ${call.function?.name ?? 'unknown'}: ${outcome}` });
    }
    if (h.content) messages.push({ role: 'assistant', content: String(h.content) });
  }

  // 失敗 turn の質問に対する人間の回答（回答が適用された後のみ再クレームされる）。
  const answers = await workerQuery(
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

// 台帳 commit は必ず epoch fence 付き（lease takeover で二重 commit しない・§5.1）。
async function settleTurn(client: PoolClient, claim: ClaimedTurn, fields: SettleFields): Promise<boolean> {
  const settled = await client.query(
    `UPDATE strata_turns SET state = $4, content = $5, tool_calls = $6, usage_jsonb = $7,
       finish_reason = $8, interaction_id = COALESCE($9, interaction_id), reason = $10, updated_at = NOW()
     WHERE session_id = $1 AND turn = $2 AND state = 'in_progress' AND lease_epoch = $3`,
    [claim.sessionId, claim.turn, claim.epoch, fields.state,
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
  try {
    return await withWorkerTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [claim.sessionId]);
      // テスト専用フック: failTurn txn も同様に殺却し（EE R6 major・drill FI-C03）、
      // runtime_fail_turn_db_error 痕跡が観測 usage 付きで 1 行残ることを検証する。
      // ゲート無しでは必ず undefined（test-hooks.ts 中央ゲート）。
      const failFailTurn = hookValue('AGENTSTACK_STRATA_TEST_FAIL_IN_FAILTURN');
      if (failFailTurn !== undefined) {
        throw Object.assign(new Error(`test hook: failTurn txn failed (${failFailTurn})`), { code: failFailTurn });
      }
      // 失敗確定も commit と同じフェンスを通す（§5.1「commit・settle・failTurn」/ 受け入れ b）。
      // lease 失効済み zombie driver の failed settle / usage / Provider 発 interaction 作成を許さない。
      // 拒否はここで吸収して false を返す（strataTick の catch 経路から throw させない）。
      await assertCommitFence(client, claim);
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
      'UPDATE strata_turns SET interaction_id = $3 WHERE session_id = $1 AND turn = $2 AND lease_epoch = $4',
      [claim.sessionId, claim.turn, interactionId, claim.epoch],
    );
    return true;
    });
  } catch (error) {
    if (error instanceof CommitFenceRejected) return recordCommitRejected(claim, result);
    throw error;
  }
}

// EE R6 major: failTurn txn が DB エラーで死ぬと commit txn と同じ被害型（Provider 支出
// 済み・台帳痕跡なし）になる。commit 分支と対に痕跡を台帳へ残してから再 throw する
// （CommitFenceRejected は failTurn 内で吸収済みなのでここへは DB 系エラーだけ届く）。
async function failTurnTraced(claim: ClaimedTurn, cfg: RuntimeConfig, reason: string, result?: StrataChatResult): Promise<boolean> {
  try {
    return await failTurn(claim, cfg, reason, result);
  } catch (error) {
    await recordCommitDbError(claim, result, error, 'failTurn');
    throw error;
  }
}

export async function strataTick(cfg: RuntimeConfig = runtimeConfig()): Promise<boolean> {
  // Issue #159(b): 実行前（claim 前）に共有ストレージの停止状態を確認する。
  if (await killSwitchHalted(workerQuery)) return false;
  const claim = await claimTurn(cfg);
  if (!claim) return false;
  const messages = await buildTranscript(claim, cfg);
  let result: StrataChatResult;
  try {
    result = await strataChat(cfg, messages, { tools: RUNTIME_TOOLS, toolChoice: 'auto', timeoutMs: cfg.timeoutMs });
  } catch (error) {
    return failTurnTraced(claim, cfg, classifyError(error));
  }
  // テスト専用フック: Provider 応答後・commit 前にハングさせ、強制終了で
  // 台帳が commit されないこと（exactly-once）と再クレーム後の再開を検証する。
  const hangMs = hookMs('AGENTSTACK_STRATA_TEST_HANG_AFTER_CALL_MS');
  if (hangMs > 0) await new Promise((resolve) => setTimeout(resolve, hangMs));
  if (await killSwitchHalted(workerQuery)) {
    // EE R6 minor: 破棄結果は台帳痕跡が残らない（stdout だけ・log rotation で消え得る）。
    // せめて観測 usage を stdout に残し、請求突合の材料lossを減らす。窓は runbook §6 に明記。
    const note = usageNoteOf(result);
    console.log(`Kill switch active: discard uncommitted turn (session=${claim.sessionId} turn=${claim.turn})${note ? ` ${note.slice(1)}` : ''} — 台帳痕跡なし（runbook §6 破棄窓）`);
    return false; // turn は in_progress のまま。AUTO_RECLAIM=read なら lease 過期後 reclaim、
                  // off なら自動復帰しない → 主 loop の announce で人間判断待ちイベント記録
  }
  try {
    return await withWorkerTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [claim.sessionId]);
      // テスト専用フック: commit txn を SQLSTATE 注入で強制殺却し（lock/statement timeout の模拟）、
      // 台帳増分未確認のまま runtime_commit_db_error 痕跡が観測 usage 付きで 1 行残ることを
      // 検証する（EE R5 major・drill FI-C02）。ゲート無しでは必ず undefined（test-hooks.ts 中央ゲート）。
      const failCommit = hookValue('AGENTSTACK_STRATA_TEST_FAIL_IN_COMMIT');
      if (failCommit !== undefined) {
        throw Object.assign(new Error(`test hook: commit txn failed (${failCommit})`), { code: failCommit });
      }
      // §5.1 commit fence: epoch 一致 + DB 時計で lease 有効を FOR UPDATE で確認する。
      // 失効・takeover 済みは throw → ロールバック → 別 txn に拒否イベント 1 行（FI-E01）。
      await assertCommitFence(client, claim);
      const live = await client.query(
        `SELECT 1 FROM sessions se JOIN agent_slots sl ON sl.slot_number = se.slot_number
         WHERE se.id = $1 AND se.released_at IS NULL AND sl.enabled AND sl.mode = 'live'`,
        [claim.sessionId],
      );
      if (!live.rowCount) {
        await client.query(
          `UPDATE strata_turns SET state = 'superseded', reason = 'slot_not_live_before_commit', updated_at = NOW()
           WHERE session_id = $1 AND turn = $2 AND state = 'in_progress' AND lease_epoch = $3`,
          [claim.sessionId, claim.turn, claim.epoch],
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
    if (error instanceof CommitFenceRejected) {
      // fence 失効: commit txn は ROLLBACK 済み（台帳増分ゼロ）。拒否イベントだけを
      // 別 txn に 1 行残し、turn 状態には触れない（FI-E01: in_progress 維持が要件）。
      // result は Provider 応答確定済み — 観測 usage を拒否イベントに添える。
      return recordCommitRejected(claim, result);
    }
    if (error instanceof TurnFailure) return failTurnTraced(claim, cfg, error.reason, error.result);
    // EE R5 major: Provider 応答確定後の commit txn で DB エラー（55P03/57014 等）。
    // 課金済み支出の台帳痕跡を runtime_commit_db_error に 1 行残してから再 throw
    // （loop の backoff・watchdog の挙動は変えない。自動再試行もしない）。
    await recordCommitDbError(claim, result, error);
    throw error;
  }
}

// turn 上限に達したのに終了宣言が無いセッションを人間へエスカレーションする
// （課金暴走ガード。claimTurn の HAVING と組み合わせて自動進行を止める）。
export async function enforceTurnLimit(cfg: RuntimeConfig): Promise<number> {
  return withWorkerTransaction(async (client) => {
    const capped = await client.query(
      `SELECT se.id AS session_id
       FROM sessions se
       JOIN agent_slots sl ON sl.slot_number = se.slot_number
       JOIN strata_turns t ON t.session_id = se.id
       WHERE se.released_at IS NULL AND se.state = 'running'
         AND sl.enabled AND sl.provider = 'strata_onprem' AND sl.mode = 'live'
         AND t.state IN ('completed', 'failed', 'superseded', 'abandoned')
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
  // Issue #158: 認証4変数の Key Vault 解決（azure-keyvault モードのみ・fail-fast）。
  // 解決値は auth.ts の同期 accessor が読むキャッシュに入る。
  // db モードでは何もしない（従来どおり env 平文を使う）。
  await ensureAuthSecrets();
  await ensureDatabase();
  // Issue #94: 起動時に DB 管理設定（admin_settings）を一度だけ読み、env を上書きする。
  // 読み書きの同期はしない（変更反映は driver 再起動時）。読み取り失敗は起動を止める。
  const storedResult = await workerQuery<{ setting_key: string; setting_value: string }>('SELECT setting_key, setting_value FROM admin_settings');
  const stored = parseStoredSettings(storedResult.rows);
  // Issue #94（PO 決定 2026-12-06）: 秘密値バックエンド。azure-keyvault では
  // 平文を拒否し、シークレット名を Key Vault から解決する（失敗は fail-fast）。
  const resolvedApiKey = await resolveStartupApiKey({
    backend: secretBackendFromEnv(process.env),
    storedApiKey: stored.apiKey,
    storedSecretRef: stored.apiKeySecretRef,
    envApiKey: process.env.AGENTSTACK_STRATA_API_KEY,
    envSecretRef: process.env.AGENTSTACK_STRATA_API_KEY_SECRET_REF,
    env: process.env,
  });
  // Issue #159(a): Access クライアント シークレットも同じ秘密値バックエンド規則に従う
  // （azure-keyvault では平文拒否・シークレット名を Key Vault から解決）。
  const resolvedAccessClientSecret = await resolveStartupAccessClientSecret({
    backend: secretBackendFromEnv(process.env),
    storedSecret: stored.accessClientSecret,
    storedSecretRef: stored.accessClientSecretRef,
    envSecret: process.env.AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET,
    envSecretRef: process.env.AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET_REF,
    env: process.env,
  });
  const dbSettings: StrataEnvSettings = {
    baseUrl: stored.baseUrl,
    apiKey: resolvedApiKey,
    apiKeySecretRef: stored.apiKeySecretRef,
    model: stored.model,
    timeoutMs: stored.timeoutMs !== undefined ? requireStoredTimeoutMs(stored.timeoutMs) : undefined,
    accessClientId: stored.accessClientId,
    accessClientSecret: resolvedAccessClientSecret,
    accessClientSecretRef: stored.accessClientSecretRef,
  };
  const cfg = runtimeConfig(process.env, dbSettings); // 内部で §8 数式 + §9 フック・ゲート検証（fail-fast）
  if (testHooksEnabled(process.env)) {
    // §9: テストフック有効化は起動時に監査 1 行（FI-G01 が正確に 1 行を assert）。
    await withWorkerTransaction(async (client) => {
      await audit(client, RUNTIME_ACTOR, 'test_hooks_enabled', 'strata-runtime', { hooks: enabledHookNames(process.env) });
    });
    console.log(`TEST HOOKS ENABLED (strata driver): ${enabledHookNames(process.env).join(', ') || '(gate only)'}`);
  }
  // Issue #159(e): 起動時の外部通信（provider モデル一覧 fail-fast プローブ）も
  // kill switch の評価対象に含める（NFR01: 停止中の worker が外部へ通信しない）。
  // 停止中はプローブをスキップしログを残す。解除後の再起動時にプローブが走る。
  if (await killSwitchHalted(workerQuery)) {
    console.log('Kill switch active: skipping startup provider probe (no external communication while halted)');
  } else {
    // fail-fast: Provider 疎通（モデル一覧）を driver 起動時に一度だけ確認する。
    const models = await strataModels(cfg);
    console.log(`Strata runtime driver: models=${models.join(',')}`);
  }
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
    // kill switch 発動中は claim 停止状態 → 503（存活だが稼働不可を区別できる health にする）
    response.writeHead(killed ? 503 : 200, { 'Content-Type': 'application/json' })
      .end(`{"running":${killed ? '"claiming_halted"' : 'true'},"killSwitch":${killed},"mode":"strata_runtime"}`);
  });
  // Issue #159(f): 待ち受けアドレスを env で上書き可能にする（デフォルトは従来どおり
  // 127.0.0.1 のみ）。コンテナ内外の probe 到達性要件に合わせ 0.0.0.0 等へ切り替えられる。
  healthServer.listen(Number(process.env.STRATA_HEALTH_PORT ?? 3102), process.env.AGENTSTACK_HEALTH_BIND_ADDRESS ?? '127.0.0.1');
  console.log(`Strata runtime driver is running (model=${cfg.model}, maxTurns=${cfg.maxTurns}, timeoutMs=${cfg.timeoutMs})`);
  let running = true;
  let wasKilled = false;
  process.on('SIGINT', () => { running = false; });
  process.on('SIGTERM', () => { running = false; });

  while (running) {
    // §10 watchdog: 1 tick が tickDeadlineMs を超えたら fail-fast exit（ハングした
    // driver が lock を握ったまま居座るのを防ぐ。supervise 前提の die-with-logging）。
    const watchdog = setTimeout(() => {
      console.error(`strata tick exceeded tickDeadlineMs=${cfg.tickDeadlineMs}: exiting fail-fast`);
      process.exit(1);
    }, cfg.tickDeadlineMs);
    try {
      // lease 過期・自動復帰不可の turn を人間判断待ちイベントとして記録（EE major-1）。
      // dedup 済みでなければ 1 行追加のみ。失敗しても claim 処理は止めない。
      await announceLeaseExpiryAwaitingHuman(cfg.autoReclaim)
        .catch((error) => console.error('lease expiry announce failed', error));
      if (await killSwitchHalted(workerQuery)) {
        if (!wasKilled) console.log('Kill switch active: strata claiming halted');
        wasKilled = true;
        await new Promise((resolve) => setTimeout(resolve, 1000));
        continue;
      }
      if (wasKilled) { console.log('Kill switch released: resuming strata claim'); wasKilled = false; }
      const workedTurn = await strataTick(cfg);
      const workedWorker = await processOne();
      await enforceUsageLimits();
      await enforceBudgetLimits();
      await enforceTurnLimit(cfg);
      if (!workedTurn && !workedWorker) await new Promise((resolve) => setTimeout(resolve, 300));
    } catch (error) {
      console.error('Strata runtime tick failed', error);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    } finally {
      clearTimeout(watchdog);
    }
  }
  await new Promise<void>((resolve, reject) => {
    healthServer.close((error) => error ? reject(error) : resolve());
  });
  await workerPool.end();
}

// import 即実行を避けたい利用（drill スクリプト等）は strataTick/enforceTurnLimit を
// 呼ぶため、エントリポイントは argv 直下でのみ起動する。
if (process.env.AGENTSTACK_STRATA_DRIVER_MAIN !== 'false') {
  main().catch(async (error: unknown) => {
    console.error('Strata runtime driver stopped', error);
    await workerPool.end().catch(() => undefined);
    process.exitCode = 1;
  });
}
