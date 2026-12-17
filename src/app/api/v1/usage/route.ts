import { NextResponse } from 'next/server';
import { errorResponse } from '@/server/api';
import { getLocalActor } from '@/server/auth';
import { ensureDatabase, query } from '@/server/db';

export const runtime = 'nodejs';

// PH8（Issue #12）: 利用量サマリと AT33 結果指標。
// token・費用はプロバイダ未検証のため null（0 にしない・HR14-05）。
export async function GET(request: Request) {
  try {
    getLocalActor(request);
    await ensureDatabase();
    const [toolStates, interventions, active, sessions, approvals, warnings, overLimit] = await Promise.all([
      query(`SELECT state, COUNT(*)::int AS count FROM tool_calls GROUP BY state`),
      query(`
        SELECT COUNT(*)::int AS count,
          AVG((evidence->>'waitSeconds')::numeric)::numeric AS avg_wait
        FROM usage_records WHERE metric = 'intervention'
      `),
      query(`SELECT COALESCE(SUM(quantity), 0)::numeric AS total FROM usage_records WHERE metric = 'active_seconds'`),
      query(`
        SELECT COUNT(*) FILTER (WHERE state = 'completed' AND termination_evidence IS NOT NULL)::int AS completed,
          COUNT(*) FILTER (WHERE state <> 'cancelled')::int AS base
        FROM sessions
      `),
      query(`
        SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM tool_approvals ta WHERE ta.tool_call_id = tc.id))::int AS approved
        FROM tool_calls tc
      `),
      query(`
        SELECT COUNT(DISTINCT target_id)::int AS count FROM audit_events
        WHERE action = 'usage_limit_exceeded'
      `),
      query(`
        SELECT COUNT(*)::int AS count
        FROM sessions se
        JOIN agent_definition_versions d ON d.id = se.agent_definition_version_id
        JOIN agent_slots sl ON sl.slot_number = se.slot_number
        LEFT JOIN usage_limit_policies p ON p.runtime_environment = sl.runtime_environment AND p.work_type = d.work_type
        WHERE se.released_at IS NULL AND se.state IN ('running', 'starting', 'waiting_input', 'waiting_approval')
          AND (NOW() - se.started_at) >= ((CASE WHEN p.max_active_minutes IS NULL THEN NULLIF(d.max_active_minutes, 0) WHEN d.max_active_minutes = 0 THEN p.max_active_minutes ELSE LEAST(d.max_active_minutes, p.max_active_minutes) END) * INTERVAL '1 minute')
      `),
    ]);

    const toolCalls = { proposed: 0, approvalPending: 0, succeeded: 0, rejected: 0, failed: 0, outcomeUnknown: 0, notApplied: 0 };
    const keyMap: Record<string, keyof typeof toolCalls> = {
      approval_pending: 'approvalPending', succeeded: 'succeeded', rejected: 'rejected',
      failed: 'failed', outcome_unknown: 'outcomeUnknown', not_applied: 'notApplied',
    };
    for (const row of toolStates.rows) {
      const total = Number(row.count);
      toolCalls.proposed += total;
      const key = keyMap[String(row.state)];
      if (key) toolCalls[key] = total;
    }

    const interventionRow = interventions.rows[0] ?? {};
    const interventionCount = Number(interventionRow.count ?? 0);
    const sessionRow = sessions.rows[0] ?? {};
    const completed = Number(sessionRow.completed ?? 0);
    const base = Number(sessionRow.base ?? 0);
    const approvalRow = approvals.rows[0] ?? {};
    const toolTotal = Number(approvalRow.total ?? 0);
    const approved = Number(approvalRow.approved ?? 0);

    const measured = (value: number) => ({ status: 'measured' as const, value });
    const unmeasured = (reason: string) => ({ status: 'unmeasured' as const, value: null, reason });

    return NextResponse.json({
      asOf: new Date().toISOString(),
      mode: 'mock',
      summary: {
        toolCalls,
        interventions: {
          count: interventionCount,
          avgWaitSeconds: interventionCount ? Number(interventionRow.avg_wait) : null,
        },
        activeSecondsRecorded: Number(active.rows[0]?.total ?? 0),
        tokens: unmeasured('プロバイダの usage 能力が未検証（MockAdapter usage: unsupported）'),
        cost: unmeasured('価格情報・プロバイダ従量計測が未接続'),
      },
      outcomes: {
        uc01CompletionRate: base > 0
          ? { ...measured(Math.round((completed / base) * 1000) / 10), unit: 'percent', detail: { completed, base } }
          : unmeasured('セッションがまだ 1 件もない'),
        timeToInterventionAvgSeconds: interventionCount > 0
          ? { ...measured(Math.round(Number(interventionRow.avg_wait) * 10) / 10), unit: 'seconds', detail: { interventions: interventionCount } }
          : unmeasured('解決された介入要求がまだ 1 件もない'),
        costPerAcceptedOutcome: unmeasured('費用が計測できないため算出不能（0 にしない）'),
        traceabilityCompleteness: toolTotal > 0
          ? { ...measured(Math.round((approved / toolTotal) * 1000) / 10), unit: 'percent', detail: { toolCalls: toolTotal, withApprovalEvidence: approved } }
          : unmeasured('Tool 呼出しがまだ 1 件もない'),
      },
      limits: {
        policy: 'Tool 呼出し数上限は Agent 定義（max_tool_calls、engineer 承認値 5）。稼働時間上限は P13 承認マトリクス usage_limit_policies（runtime_environment × work_type: オンプレ×コード開発 480 分、オンプレ×その他 240 分、クラウド×コード開発 60 分、クラウド×その他 30 分）。定義レベルの max_active_minutes>0 はより厳しい上限としてマトリクスと両方適用。延長判断は 15 分の猶予窓。オンプレでは費用上限は設けず稼働時間を記録のみ。クラウド予算はワークスペース単位の月次既定 100,000 円（集計窓は UTC 暦月）を管理者（approver）が管理画面で変更可能（Issue #69 実装済み）。当月の cost_jpy 記録が 0 件の間は「予算内」と扱わない（HR14-05）。',
        warnedSessions: Number(warnings.rows[0]?.count ?? 0),
        overLimitActiveSessions: Number(overLimit.rows[0]?.count ?? 0),
      },
    });
  } catch (error) {
    return errorResponse(error, 'Usage summary failed');
  }
}
