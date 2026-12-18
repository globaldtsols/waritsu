import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { actionDigest } from '../src/domain/action-digest';
import { resolveCloudMonthlyBudgetJpy, BUDGET_SETTING_KEY } from '../src/server/budget-settings';
import { withWorkerTransaction, workerQuery } from '../src/server/db';
import { killSwitchHalted } from '../src/server/kill-switch';
import { hookMs } from '../src/server/test-hooks';

// テスト専用フック（Issue #11 障害注入・#36 §9 で中央ゲート配下）:
// AGENTSTACK_ENABLE_TEST_HOOKS=1 が無いと発火しない（hookMs は必ず 0 を返す）。
// claim 後・トランザクション内でハングさせ、SIGKILL 時のロールバックを実過程で検証する。
async function holdTransaction(client: PoolClient, key: string): Promise<void> {
  const ms = hookMs(key);
  if (!ms) return;
  await client.query('SELECT 1');
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function processOne(): Promise<boolean> {
  // Issue #159(b): 実行前（claim 前）に共有ストレージの停止状態を確認する。
  if (await killSwitchHalted(workerQuery)) return false;
  return withWorkerTransaction(async (client) => {
    // 稼働時間上限を超過したセッションの判断系以外の command は claim しない（自動進行の停止・PH8）。
    // 人間の判断（budget/permission_decision）は上限超過でも常に処理できなければならない。
    const result = await client.query(`
      SELECT o.command_id, c.session_id, c.interaction_id, c.task_id, c.request_version,
        c.command_type, c.payload, sl.mode AS slot_mode
      FROM outbox o
      JOIN commands c ON c.id = o.command_id
      JOIN sessions se ON se.id = c.session_id
      LEFT JOIN agent_definition_versions d ON d.id = se.agent_definition_version_id
      LEFT JOIN agent_slots sl ON sl.slot_number = se.slot_number
      LEFT JOIN usage_limit_policies p ON p.runtime_environment = sl.runtime_environment AND p.work_type = d.work_type
      WHERE o.status = 'pending'
        AND (
          c.command_type IN ('permission_decision', 'budget_decision')
          -- 実効上限: 定義 0 はマトリクス値、>0 は LEAST(定義, マトリクス)。
          -- マトリクス行欠落時は定義の明示上限（>0）をフォールバックに使う（fail-safe、無制限にしない）。
          OR ((CASE WHEN p.max_active_minutes IS NULL THEN NULLIF(d.max_active_minutes, 0)
                    WHEN d.max_active_minutes = 0 THEN p.max_active_minutes
                    ELSE LEAST(d.max_active_minutes, p.max_active_minutes) END) IS NULL)
          OR se.limit_extension_until > NOW()
          OR (NOW() - se.started_at) < ((CASE WHEN p.max_active_minutes IS NULL THEN NULLIF(d.max_active_minutes, 0)
                    WHEN d.max_active_minutes = 0 THEN p.max_active_minutes
                    ELSE LEAST(d.max_active_minutes, p.max_active_minutes) END) * INTERVAL '1 minute')
        )
        -- Issue #69: クラウド予算超過警告（request-budget-month-*）が open/responding の間、
        -- および deny で Session が blocked になった後は、判断系以外の command を claim しない
        -- （フォールバック UPDATE で waiting_approval/blocked が running に戻るのを防ぐ）。
        -- 判断系 command_type（permission/budget_decision）は人間の判断として常に claim する。
        AND (
          c.command_type IN ('permission_decision', 'budget_decision')
          OR NOT EXISTS (
            SELECT 1 FROM interaction_requests ibr
            WHERE ibr.session_id = se.id AND ibr.id LIKE 'request-budget-month-%'
              AND (ibr.state IN ('open', 'responding') OR se.state = 'blocked')
          )
        )
      ORDER BY o.created_at
        FOR UPDATE OF o SKIP LOCKED
      LIMIT 1
    `);
    if (!result.rowCount) return false;

    const command = result.rows[0];
    // PH10/M3: Live（Strata on-prem）枠のセッションは文言・台帳上の証拠を
    // モックと区別する（mock 経路のバイト互換は維持）。
    const isLive = command.slot_mode === 'live';
    const subject = isLive ? 'Strata' : 'モック';
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [command.session_id]);
    await holdTransaction(client, 'AGENTSTACK_WORKER_TEST_HANG_MS');
    const decision = command.payload.decision as string | undefined;
    const nextSessionState = ['permission_decision', 'budget_decision'].includes(command.command_type) && decision === 'deny'
      ? 'blocked'
      : 'running';

    if (command.interaction_id) {
      const opened = await client.query('SELECT kind, created_at FROM interaction_requests WHERE id = $1', [command.interaction_id]);
      const interaction = await client.query(
        `UPDATE interaction_requests SET state = 'resolved', resolved_at = NOW()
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
      // 人の判断 1 件 intervention として台帳化。待機時間は介入リードタイム（AT33）に使う。
      if (opened.rowCount) {
        const waitSeconds = Math.round(((Date.now() - new Date(opened.rows[0].created_at).getTime()) / 1000) * 10) / 10;
        await client.query(
          `INSERT INTO usage_records (session_id, metric, quantity, source, evidence)
           VALUES ($1, 'intervention', 1, 'worker', $2::jsonb)`,
          [command.session_id, JSON.stringify({ interactionId: command.interaction_id, kind: opened.rows[0].kind, waitSeconds })],
        );
      }
      // PH9（Issue #8・AT13）: 子エージェント隔離に対する人間の判断を隔離台帳へ反映する。
      // deny は後続の汎用分岐で Session が blocked になり自動進行が止まる（隔離維持）。
      if (command.interaction_id?.startsWith('request-child-')) {
        await client.query(
          `UPDATE child_agent_events
             SET state = CASE WHEN $1 = 'allow' THEN 'human_allowed' ELSE 'human_denied' END,
                 suppression_basis = CASE WHEN $1 = 'allow' THEN 'decision:' || $2 ELSE suppression_basis END,
                 decided_at = NOW()
           WHERE interaction_id = $2 AND state = 'isolated'`,
          [decision ?? 'deny', command.interaction_id],
        );
        await client.query(
          `INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'child_agent_decision', $2)`,
          [command.session_id, decision === 'allow'
            ? '人間の都度根拠により子エージェントを許可。同種の再度の発生は改めて判断が必要'
            : '人間が子エージェントを拒否。隔離を維持し、Session の自動進行を停止'],
        );
        await client.query(
          `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
           VALUES ('mock-worker', 'system', 'child_agent_decision_applied', $1, $2::jsonb)`,
          [command.interaction_id, JSON.stringify({ sessionId: command.session_id, decision: decision ?? 'deny' })],
        );
      }
    }

    // 上限警告 interaction への「延長」判断は 15 分の猶予窓を与え、期限切れで再警告する。
    if (command.command_type === 'budget_decision' && command.interaction_id?.startsWith('request-usage-limit-') && decision === 'allow') {
      await client.query("UPDATE sessions SET limit_extension_until = NOW() + INTERVAL '15 minutes' WHERE id = $1", [command.session_id]);
    }

    let completionHeld = false;
    const toolOutcome = command.command_type === 'permission_decision' && command.interaction_id
      ? await executeApprovedTool(client, command.interaction_id as string, decision, isLive)
      : null;

    if (toolOutcome) {
      await client.query(
        `UPDATE sessions SET state = $2, last_response_at = NOW(), last_synced_at = NOW(), version = version + 1
         WHERE id = $1 AND released_at IS NULL AND state NOT IN ('cancel_requested', 'completed', 'cancelled')`,
        [command.session_id, toolOutcome.sessionState],
      );
    } else if (command.command_type === 'complete_session' && await hasUnreconciledTool(client, command.session_id)) {
      completionHeld = true;
      await client.query(
        `UPDATE sessions SET state = 'unknown', last_synced_at = NOW(), version = version + 1
         WHERE id = $1 AND released_at IS NULL`,
        [command.session_id],
      );
    } else if (command.command_type === 'complete_session') {
      await client.query(
        `UPDATE sessions SET state = 'completed', termination_evidence = $2,
         released_at = NOW(), last_synced_at = NOW(), version = version + 1 WHERE id = $1`,
        [command.session_id, isLive ? 'strata_runtime_completed' : 'mock_adapter_completed'],
      );
      await client.query(
        `INSERT INTO usage_records (session_id, metric, quantity, source, evidence)
         SELECT id, 'active_seconds', EXTRACT(EPOCH FROM (NOW() - started_at)), 'worker', '{}'::jsonb
         FROM sessions WHERE id = $1`,
        [command.session_id],
      );
      await client.query('UPDATE slot_reservations SET released_at = NOW() WHERE session_id = $1 AND released_at IS NULL', [command.session_id]);
      await client.query(
        "UPDATE tasks SET status = 'review_pending', updated_at = NOW() WHERE id = $1 AND status = 'in_progress'",
        [command.task_id],
      );
    } else {
      await client.query(
        `UPDATE sessions SET state = $2, last_response_at = NOW(), last_synced_at = NOW(), version = version + 1
         WHERE id = $1 AND released_at IS NULL AND state NOT IN ('cancel_requested', 'completed', 'cancelled')`,
        [command.session_id, nextSessionState],
      );
    }
    await client.query(
      `UPDATE commands SET state = $2 WHERE id = $1`,
      [command.command_id, completionHeld ? 'failed' : toolOutcome?.commandState ?? 'delivered_observed'],
    );
    await client.query(
      `UPDATE outbox SET status = 'completed', attempts = attempts + 1, processed_at = NOW()
       WHERE command_id = $1`,
      [command.command_id],
    );
    await client.query(
      `INSERT INTO session_events (session_id, event_type, summary)
       VALUES ($1, $3, $2)`,
      [command.session_id, toolOutcome ? toolOutcome.summary : completionHeld
        ? '結果不明のToolが未照合のため終了せず、照合まで枠を保持'
        : command.command_type === 'answer_question'
        ? `${subject}セッションが回答を受信し、作業を再開`
        : command.command_type === 'start_task'
          ? `空き枠を予約し、${subject}Taskを開始`
          : command.command_type === 'complete_session'
            ? `${subject}実行の終了を確認し、枠を解放`
            : `${subject}セッションが人間の判断を反映し、${nextSessionState === 'running' ? '作業を再開' : '停止状態を維持'}`,
        isLive ? 'runtime_observed' : 'mock_observed'],
    );
    await client.query(
      `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
       VALUES ($3, 'system', $4, $1, $2::jsonb)`,
      [command.command_id, JSON.stringify({ sessionId: command.session_id, state: toolOutcome?.sessionState ?? nextSessionState, toolCallState: toolOutcome?.toolCallState }),
        isLive ? 'worker' : 'mock-worker', isLive ? 'runtime_delivery_observed' : 'mock_delivery_observed'],
    );
    return true;
  });
}

type ToolOutcome = { sessionState: string; toolCallState: string; commandState: string; summary: string };

async function executeApprovedTool(client: PoolClient, interactionId: string, decision: string | undefined, live: boolean): Promise<ToolOutcome | null> {
  const actorLabel = live ? 'Strata実行' : 'モックAI';
  const found = await client.query(
    `SELECT tc.id, tc.tool_name, tc.arguments, tc.action_digest, tc.fault_injection, td.version AS tool_version,
       ta.id AS approval_id, ta.action_digest AS approved_digest, ta.decision, ta.consumed_at,
       ta.expires_at > clock_timestamp() AS approval_unexpired
     FROM tool_calls tc
     JOIN tool_definitions td ON td.name = tc.tool_name
     LEFT JOIN tool_approvals ta ON ta.tool_call_id = tc.id
     WHERE tc.interaction_id = $1 AND tc.state = 'approval_pending' FOR UPDATE OF tc`,
    [interactionId],
  );
  if (!found.rowCount) return null;
  const call = found.rows[0];
  const finish = async (toolCallState: string, result: object) => {
    await client.query(
      'UPDATE tool_calls SET state = $2, result = $3::jsonb, updated_at = NOW() WHERE id = $1',
      [call.id, toolCallState, JSON.stringify(result)],
    );
  };
  if (decision !== 'allow' || call.decision !== 'allow') {
    await finish('rejected', { reason: 'human_denied' });
    return { sessionState: 'running', toolCallState: 'rejected', commandState: 'delivered_observed', summary: `Tool実行は拒否されました。${actorLabel}は別案で作業を継続` };
  }
  const currentDigest = actionDigest(call.tool_name, Number(call.tool_version), call.arguments);
  // Issue #81（P12）: 承認失効は DB 時計（clock_timestamp）基準で判定する。
  if (call.consumed_at || !call.approval_unexpired
    || call.approved_digest !== call.action_digest || currentDigest !== call.approved_digest) {
    await finish('failed', { reason: 'approval_not_valid_for_action' });
    return { sessionState: 'blocked', toolCallState: 'failed', commandState: 'failed', summary: '承認内容と操作が一致しないため、Toolを実行せず停止' };
  }
  // escalation レビュー対応: 消費直前に失効・消費状態を再確認する（SELECT 後・適用前の
  // トランザクション内での失効通過を防ぐ。rowCount 0 なら fail-closed）。
  const consumed = await client.query(
    'UPDATE tool_approvals SET consumed_at = clock_timestamp() WHERE id = $1 AND consumed_at IS NULL AND expires_at > clock_timestamp()',
    [call.approval_id],
  );
  if (consumed.rowCount !== 1) {
    // 消費直前の失効・二重消費は SELECT 時判定と異なる原因なので reason を分けてフォレンジックを可能にする。
    await finish('failed', { reason: 'approval_expired_or_consumed' });
    return { sessionState: 'blocked', toolCallState: 'failed', commandState: 'failed', summary: '承認が無効または失効しているため、Toolを実行せず停止' };
  }
  const applied = await client.query(
    `UPDATE mock_tickets SET status = $2, comment = $3, applied_by_tool_call = $4, updated_at = NOW() WHERE ticket_id = $1`,
    [call.arguments.ticketId, call.arguments.status, call.arguments.comment ?? '', call.id],
  );
  if (applied.rowCount !== 1) {
    await finish('failed', { reason: 'target_not_found', ticketId: call.arguments.ticketId });
    return { sessionState: 'running', toolCallState: 'failed', commandState: 'failed', summary: `対象の模擬チケット（${call.arguments.ticketId}）が存在しないため未反映` };
  }
  await client.query(
    'INSERT INTO mock_ticket_applications (tool_call_id, ticket_id, status, comment) VALUES ($1, $2, $3, $4)',
    [call.id, call.arguments.ticketId, call.arguments.status, call.arguments.comment ?? ''],
  );
  // テスト専用フック（Issue #11 障害注入）: 副作用適用後・commit 前にハングさせ、
  // 強制終了で副作用ごとロールバックされること（二重適用にならないこと）を検証する。
  await holdTransaction(client, 'AGENTSTACK_WORKER_TEST_HANG_AFTER_APPLY_MS');
  if (call.fault_injection === 'outcome_unknown') {
    await finish('outcome_unknown', { reason: 'mock_response_lost' });
    return { sessionState: 'unknown', toolCallState: 'outcome_unknown', commandState: 'outcome_unknown', summary: 'Tool応答を受信できず結果不明。自動再送せず、照合まで枠を保持' };
  }
  await finish('succeeded', { ticketId: call.arguments.ticketId, status: call.arguments.status });
  return { sessionState: 'running', toolCallState: 'succeeded', commandState: 'delivered_observed', summary: `承認済みToolを1回実行（${call.arguments.ticketId} → ${call.arguments.status}）` };
}

// PH8（Issue #12 / #68）稼働時間上限の警告と自動進行停止。
// 実効上限は P13 承認マトリクス usage_limit_policies（agent_slots.runtime_environment ×
// agent_definition_versions.work_type）。定義の max_active_minutes > 0 はより厳しい追加上限として
// マトリクスと両方適用（実効値 = LEAST(定義値, マトリクス値)。定義 0 はマトリクス値のみ）。
// マトリクス行が欠けた場合は定義の明示上限（>0）をフォールバックに使う（fail-safe。
// claim 側・usage API 集計と同じ CASE 式を維持すること）。
// 上限超過のセッションに budget 警告を作り waiting_approval にして待機させる。
// claim 側（processOne）も判断系以外の command を弾くので二重に進行しない。
export async function enforceUsageLimits(): Promise<number> {
  return withWorkerTransaction(async (client) => {
    const candidates = await client.query(`
      SELECT se.id, sl.runtime_environment, d.work_type,
        (CASE WHEN p.max_active_minutes IS NULL THEN NULLIF(d.max_active_minutes, 0)
              WHEN d.max_active_minutes = 0 THEN p.max_active_minutes
              ELSE LEAST(d.max_active_minutes, p.max_active_minutes) END) AS effective_limit,
        EXTRACT(EPOCH FROM (NOW() - se.started_at)) / 60 AS elapsed_minutes
      FROM sessions se
      JOIN agent_definition_versions d ON d.id = se.agent_definition_version_id
      JOIN agent_slots sl ON sl.slot_number = se.slot_number
      LEFT JOIN usage_limit_policies p ON p.runtime_environment = sl.runtime_environment AND p.work_type = d.work_type
      WHERE se.released_at IS NULL
        AND se.state IN ('running', 'starting', 'waiting_input')
        AND (NOW() - se.started_at) >= ((CASE WHEN p.max_active_minutes IS NULL THEN NULLIF(d.max_active_minutes, 0)
              WHEN d.max_active_minutes = 0 THEN p.max_active_minutes
              ELSE LEAST(d.max_active_minutes, p.max_active_minutes) END) * INTERVAL '1 minute')
        AND (se.limit_extension_until IS NULL OR se.limit_extension_until <= NOW())
        AND NOT EXISTS (
          SELECT 1 FROM interaction_requests ir
          WHERE ir.session_id = se.id AND ir.id LIKE 'request-usage-limit-%' AND ir.state IN ('open', 'responding')
        )
      FOR UPDATE OF se SKIP LOCKED
    `);
    let warned = 0;
    for (const row of candidates.rows) {
      const interactionId = `request-usage-limit-${randomUUID()}`;
      const limit = Number(row.effective_limit);
      const elapsed = Math.floor(Number(row.elapsed_minutes));
      await client.query(
        `INSERT INTO interaction_requests (id, session_id, kind, title, prompt, options, state, version, expires_at)
         VALUES ($1, $2, 'budget', '稼働時間上限到達の警告', $3, '["15分延長して継続", "上限を維持して停止"]'::jsonb, 'open', 1, NOW() + INTERVAL '1 day')`,
        [interactionId, row.id, `上限 ${limit} 分（環境 ${row.runtime_environment}×作業種別 ${row.work_type}）に対して経過 ${elapsed} 分。自動進行を停止しました。延長しなければこの枠は停止状態になります。`],
      );
      await client.query("UPDATE sessions SET state = 'waiting_approval', version = version + 1 WHERE id = $1 AND released_at IS NULL", [row.id]);
      await client.query(
        "INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'limit_reached', $2)",
        [row.id, `稼働時間上限 ${limit} 分に到達（環境 ${row.runtime_environment}×作業種別 ${row.work_type}）。自動進行を停止し、人間の判断を要求`],
      );
      await client.query(
        `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
         VALUES ('mock-worker', 'system', 'usage_limit_exceeded', $1, $2::jsonb)`,
        [row.id, JSON.stringify({ metric: 'active_minutes', limit, runtimeEnvironment: row.runtime_environment, workType: row.work_type, elapsedMinutes: elapsed, interactionId })],
      );
      warned += 1;
    }
    return warned;
  });
}

// Issue #69（P13 PO 承認 2026-11-30）: クラウド LLM 月次予算の強制（HR14-05 / AT20 準拠）。
// 予算上限は admin_settings の budget.cloud_monthly_limit_jpy（既定 100,000 円、管理画面から変更可）。
// 集計窓は UTC 暦月。オンプレ LLM には費用上限を設けない（2026-11-28 決定）ため、
// cost_jpy 台帳行に紐づくセッションだけを候補にする。
// HR14-05: 費用未取得を 0 と扱わない — 当月の cost_jpy 計測記録が 1 件も無い間は
// 「予算内」とは言えず強制もしない（費用計測源＝プロバイダ単価の接続は未実装のため
// 現行のモック経路では記録が作られず、この分岐は常に 0 を返すのが正しい挙動）。
// 超過時は費用記録のあるアクティブセッションに budget 警告を作り waiting_approval にする。
// 人間の判断（budget_decision）は claim 側で常に処理される。
// 「予算を上げて継続」で allow しても上限据え置きなら次のループで再警告され、
// 「予算を維持して停止」で deny なら Session は blocked になる（fail-closed）。
export async function enforceBudgetLimits(): Promise<number> {
  return withWorkerTransaction(async (client) => {
    const setting = await client.query('SELECT setting_value FROM admin_settings WHERE setting_key = $1', [BUDGET_SETTING_KEY]);
    const limitJpy = resolveCloudMonthlyBudgetJpy(setting.rowCount ? String(setting.rows[0].setting_value) : undefined);
    const usage = await client.query(
      `SELECT COUNT(*)::int AS records, COALESCE(SUM(quantity), 0)::numeric AS used_jpy
       FROM usage_records
       WHERE metric = 'cost_jpy'
         AND occurred_at >= date_trunc('month', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
         AND occurred_at < (date_trunc('month', NOW() AT TIME ZONE 'UTC') + INTERVAL '1 month') AT TIME ZONE 'UTC'`,
    );
    if (!usage.rows[0].records) return 0;
    const usedJpy = Number(usage.rows[0].used_jpy);
    if (usedJpy <= limitJpy) return 0;
    const candidates = await client.query(`
      SELECT se.id
      FROM sessions se
      WHERE se.released_at IS NULL
        AND se.state IN ('running', 'starting', 'waiting_input')
        AND EXISTS (
          SELECT 1 FROM usage_records ur
          WHERE ur.session_id = se.id AND ur.metric = 'cost_jpy'
            AND ur.occurred_at >= date_trunc('month', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
            AND ur.occurred_at < (date_trunc('month', NOW() AT TIME ZONE 'UTC') + INTERVAL '1 month') AT TIME ZONE 'UTC'
        )
        AND NOT EXISTS (
          SELECT 1 FROM interaction_requests ir
          WHERE ir.session_id = se.id AND ir.id LIKE 'request-budget-month-%' AND ir.state IN ('open', 'responding')
        )
      FOR UPDATE OF se SKIP LOCKED
    `);
    let warned = 0;
    for (const row of candidates.rows) {
      const interactionId = `request-budget-month-${randomUUID()}`;
      await client.query(
        `INSERT INTO interaction_requests (id, session_id, kind, title, prompt, options, state, version, expires_at)
         VALUES ($1, $2, 'budget', 'クラウド月次予算超過の警告', $3, '["予算を上げて継続", "予算を維持して停止"]'::jsonb, 'open', 1, NOW() + INTERVAL '1 day')`,
        [interactionId, row.id, `クラウド LLM 月次予算 ${limitJpy} 円（UTC 暦月）に対して ${usedJpy} 円を記録済み。この Session を含め自動進行を停止しました。管理画面で予算を引き上げない場合、同じ警告が繰り返されます。`],
      );
      await client.query("UPDATE sessions SET state = 'waiting_approval', version = version + 1 WHERE id = $1 AND released_at IS NULL", [row.id]);
      await client.query(
        "INSERT INTO session_events (session_id, event_type, summary) VALUES ($1, 'limit_reached', $2)",
        [row.id, `クラウド月次予算 ${limitJpy} 円に対する利用額 ${usedJpy} 円（UTC 暦月）で自動進行を停止し、人間の判断を要求`],
      );
      await client.query(
        `INSERT INTO audit_events (actor_id, actor_role, action, target_id, details)
         VALUES ('mock-worker', 'system', 'cloud_budget_exceeded', $1, $2::jsonb)`,
        [row.id, JSON.stringify({ metric: 'cost_jpy', limitJpy, usedJpy, interactionId })],
      );
      warned += 1;
    }
    return warned;
  });
}

async function hasUnreconciledTool(client: PoolClient, sessionId: string): Promise<boolean> {
  const unresolved = await client.query(
    "SELECT 1 FROM tool_calls WHERE session_id = $1 AND state = 'outcome_unknown' LIMIT 1",
    [sessionId],
  );
  return Boolean(unresolved.rowCount);
}
