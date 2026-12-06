'use client';

import {
  Activity,
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CheckCheck,
  ChevronRight,
  ClipboardCopy,
  CircleHelp,
  Clock3,
  Command,
  Database,
  FileCheck2,
  ListTodo,
  LoaderCircle,
  MessageCircleQuestion,
  PanelsTopLeft,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { EXECUTIVE_CONSTRAINTS_MAX, EXECUTIVE_GOAL_MAX, REVISION_SUMMARY_MAX } from '@/contracts/workflow';
import {
  MANUAL_HANDOFF_DISMISSED_NOTICE,
  MANUAL_HANDOFF_STALE_NOTICE,
  adoptManualHandoff,
  commitManualHandoff,
  syncManualHandoff,
  type ManualHandoffSnapshot,
} from '@/domain/manual-handoff-sync';
import { MANUAL_HANDOFF_MESSAGES } from '@/contracts/manual-handoff';
import { applyStreamEvent } from '@/domain/event-stream';
import { AdminBudgetPanel, AdminSettingsPanel, AdminTtlPanel } from '@/components/admin-settings';
import { SessionsPanel } from '@/components/sessions-panel';

type ViewId = 'overview' | 'sessions' | 'workflow' | 'tasks' | 'activity' | 'admin';
type Interaction = {
  id: string;
  kind: 'question' | 'permission' | 'budget';
  title: string;
  prompt: string;
  options: string[];
  state: 'open' | 'responding';
  version: number;
  expiresAt: string;
  slotNumber: number;
  roleLabel: string;
  taskTitle: string | null;
};
type Slot = {
  slotNumber: number;
  role: string;
  label: string;
  provider: string;
  mode: 'mock' | 'manual' | 'live';
  session: null | {
    id: string;
    state: string;
    startedAt: string;
    lastResponseAt: string | null;
    lastSyncedAt: string;
    definitionVersion: number | null;
    allowedTools: string[];
    model: string | null;
    inputArtifactVersionId: string | null;
  };
  task: null | { id: string; title: string; status: string; priority: string };
  manualHandoff: null | {
    draftText: string;
    savedAt: string;
    copiedAt: string | null;
    reportedAppliedAt: string | null;
    version: number;
  };
};
type Task = {
  id: string;
  title: string;
  status: string;
  priority: string;
  assigneeSlot: number | null;
  assigneeRole: string | null;
  requirementVersionId: string | null;
  acceptanceCriteria: string;
  blockedReason: string | null;
  dependsOn: string[];
  updatedAt: string;
};
type ArtifactVersion = {
  artifactId: string;
  kind: 'plan' | 'business_requirement' | 'development_requirement';
  title: string;
  versionId: string;
  versionNumber: number;
  content: { summary: string; items: string[]; assumptions: string[] };
  status: 'draft' | 'approved' | 'rejected' | 'superseded' | 'upstream_changed';
  parentVersionIds: string[];
  authorType: 'human' | 'mock_ai';
  createdAt: string;
};
type ToolCall = {
  id: string;
  sessionId: string;
  toolName: string;
  arguments: Record<string, string>;
  actionDigest: string;
  state: string;
  createdAt: string;
};
type TimelineEvent = {
  id: number;
  sessionId: string;
  kind: string;
  summary: string;
  createdAt: string;
  roleLabel: string;
  source: 'mock' | 'manual' | 'automatic';
};
type AuditEvent = {
  id: number;
  actorId: string;
  actorRole: string;
  action: string;
  targetId: string;
  details: Record<string, unknown>;
  createdAt: string;
};
type UsageSummary = {
  toolCallsTotal: number;
  toolCallsSucceeded: number;
  interventions: number;
  avgWaitSeconds: number | null;
  activeSeconds: number;
};
// HR13（#61）: 承認済み・未実行の承認。実行前に取り消し可能な項目。
type Approval = {
  id: string;
  toolCallId: string;
  toolName: string;
  actionDigest: string;
  interactionId: string;
  slotNumber: number;
  roleLabel: string;
  taskTitle: string | null;
  expiresAt: string;
};
type DashboardData = {
  mode: string;
  identity: string;
  actorId: string;
  actorRole: 'operator' | 'approver';
  slots: Slot[];
  interactions: Interaction[];
  approvals: Approval[];
  events: TimelineEvent[];
  audits: AuditEvent[];
  tasks: Task[];
  artifacts: ArtifactVersion[];
  toolCalls: ToolCall[];
  usage: UsageSummary | null;
};

function usageSummaryLine(usage: UsageSummary | null | undefined): string {
  if (!usage) return '費用・利用量は未取得です。';
  const wait = usage.avgWaitSeconds === null ? '平均待機 未取得' : `平均待機 ${usage.avgWaitSeconds.toFixed(1)}秒`;
  return `ローカル台帳: Tool ${usage.toolCallsTotal} 件（成功 ${usage.toolCallsSucceeded}）・介入 ${usage.interventions} 回（${wait}）。token・費用は未取得。`;
}

const navItems: { id: ViewId; label: string; icon: typeof PanelsTopLeft }[] = [
  { id: 'overview', label: 'ダッシュボード', icon: PanelsTopLeft },
  { id: 'sessions', label: 'セッション', icon: Command },
  { id: 'workflow', label: '企画・要件', icon: FileCheck2 },
  { id: 'tasks', label: '作業キュー', icon: ListTodo },
  { id: 'activity', label: 'アクティビティ', icon: Activity },
];
// Issue #94（PO 指示）: 管理メニューは管理者ロール（approver）を持つ人だけに表示する。
const adminNavItem: { id: ViewId; label: string; icon: typeof PanelsTopLeft } = { id: 'admin', label: '管理', icon: Settings };

const stateLabels: Record<string, string> = {
  queued: '待機中',
  starting: '起動中',
  running: '稼働中',
  waiting_input: '回答待ち',
  waiting_approval: '承認待ち',
  blocked: 'ブロック',
  suspended: '一時停止',
  completed: '完了',
  failed: 'エラー',
  cancel_requested: '終了確認中',
  cancelled: '終了',
  unknown: '状態不明',
};
const taskLabels: Record<string, string> = {
  queued: 'キュー',
  in_progress: '進行中',
  review_pending: 'レビュー待ち',
  blocked: 'ブロック',
  changes_requested: '差戻し',
  completed: '完了',
};
const artifactKindLabels: Record<ArtifactVersion['kind'], string> = {
  plan: '企画',
  business_requirement: '業務要求',
  development_requirement: '開発要件',
};
const artifactStatusLabels: Record<ArtifactVersion['status'], string> = {
  draft: '承認待ち',
  approved: '承認済み',
  rejected: '差戻し',
  superseded: '旧版',
  upstream_changed: '上流変更',
};
const toolCallLabels: Record<string, string> = {
  approval_pending: '承認待ち',
  rejected: '拒否',
  succeeded: '実行済み',
  failed: '未実行（承認不一致）',
  outcome_unknown: '結果不明',
  not_applied: '未反映',
};
const eventIcons: Record<string, typeof Activity> = {
  question_asked: MessageCircleQuestion,
  approval_requested: ShieldAlert,
  answer_received: MessageCircleQuestion,
  approval_decision: ShieldCheck,
  mock_observed: CheckCheck,
  completion_requested: Clock3,
};

function formatTime(value?: string | null) {
  if (!value) return '未取得';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '未取得';
  return new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

function timeAgo(value?: string | null) {
  if (!value) return '未取得';
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime());
  if (!Number.isFinite(elapsed)) return '未取得';
  if (elapsed < 60000) return '1分未満前';
  if (elapsed < 3600000) return `${Math.floor(elapsed / 60000)}分前`;
  if (elapsed < 86400000) return `${Math.floor(elapsed / 3600000)}時間前`;
  return `${Math.floor(elapsed / 86400000)}日前`;
}

function statusLabel(status: string) {
  return stateLabels[status] ?? status;
}

function eventTime(event: TimelineEvent) {
  return `${formatTime(event.createdAt)} · ${event.roleLabel}`;
}

export function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [streamConnected, setStreamConnected] = useState(false);
  const [view, setView] = useState<ViewId>('overview');
  const [activeInteractionId, setActiveInteractionId] = useState<string | null>(null);
  const [activeSlotNumber, setActiveSlotNumber] = useState<number | null>(null);
  // 選択中の項目はサーバー側データから常に引き直す。失敗時の再取得で expectedVersion 等の陳腐化を防ぐ。
  const activeInteraction = data?.interactions.find((item) => item.id === activeInteractionId) ?? null;
  const activeSlot = data?.slots.find((item) => item.slotNumber === activeSlotNumber) ?? null;
  const [activeApprovalId, setActiveApprovalId] = useState<string | null>(null);
  const activeApproval = data?.approvals.find((item) => item.id === activeApprovalId) ?? null;
  const [selectedOption, setSelectedOption] = useState('');
  const [writtenAnswer, setWrittenAnswer] = useState('');
  const [decisionReason, setDecisionReason] = useState('');
  const [revokeReason, setRevokeReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');

  // 取得結果を返す。失敗時の原因判別など、直後の状態を参照したい呼び出し側が使う（#15）。
  async function refreshDashboard(): Promise<DashboardData | null> {
    try {
      const response = await fetch('/api/v1/dashboard', { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'ダッシュボードを読み込めません');
      const next = body as DashboardData;
      setData(next);
      setError('');
      return next;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '接続できません');
      return null;
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    let debounce: number | null = null;
    let source: EventSource;
    const load = async () => {
      try {
        const response = await fetch('/api/v1/dashboard', { cache: 'no-store' });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'ダッシュボードを読み込めません');
        if (active) {
          setData(body as DashboardData);
          setError('');
        }
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : '接続できません');
      } finally {
        if (active) setLoading(false);
      }
    };
    // #10: 'update' はイベント1件分の全フィールドを持つ diff。全取得せずタイムラインへ
    // 差分適用する。切断中は EventSource が Last-Event-ID を持って自動再接続し、サーバーが
    // 取りこぼし行を送り返すのでタイムラインは全体再読み込みなしに復元できる。
    // slots/キュー等の差分に含まれない集約は 2s デバウンスの全体取得で更新する。
    const connect = (): EventSource => {
      const es = new EventSource('/api/v1/events');
      es.onopen = () => setStreamConnected(true);
      es.onerror = () => setStreamConnected(false);
      es.addEventListener('update', (event: Event) => {
        const message = event as MessageEvent;
        let item: TimelineEvent | null = null;
        try {
          const parsed = JSON.parse(message.data) as TimelineEvent;
          if (typeof parsed.id === 'number' && typeof parsed.createdAt === 'string') item = parsed;
        } catch {
          item = null;
        }
        if (item) {
          const applied = item;
          setData((prev) => (prev ? { ...prev, events: applyStreamEvent(prev.events, applied) } : prev));
        } else {
          void load(); // ペイロードが不正なら全体の再取得で収斂させる
        }
        if (debounce) window.clearTimeout(debounce);
        debounce = window.setTimeout(() => {
          debounce = null;
          void load();
        }, 2000);
      });
      es.addEventListener('status', () => { void load(); }); // degraded 通知は全体取得
      return es;
    };
    void load();
    source = connect();
    const interval = window.setInterval(() => {
      // サーバー停止などで EventSource が恒久クローズしたら再接続し、全体取得で
      // クローズ〜再接続間の穴を埋める（閉じた瞬間は通知されないため定期点検する）。
      if (source.readyState === EventSource.CLOSED) source = connect();
      void load();
    }, 15000);
    return () => {
      active = false;
      if (debounce) window.clearTimeout(debounce);
      source.close();
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(''), 4200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  // 失敗した操作は {path, body, key} を保持し、同一内容の再試行で同じ Idempotency-Key を使う。
  // サーバーに届いたのにクライアント側で失敗が見えた場合の再送（草案の二重作成）を防ぐため。
  const pendingIntent = useRef<{ path: string; body: string; key: string } | null>(null);

  async function submitAction(path: string, payload: object, successMessage?: string): Promise<boolean> {
    const bodyJson = JSON.stringify(payload);
    const intent = pendingIntent.current;
    const idempotencyKey = intent && intent.path === path && intent.body === bodyJson ? intent.key : crypto.randomUUID();
    setBusy(true);
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: bodyJson,
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? '操作を受け付けられません');
      pendingIntent.current = null;
      setToast(body.state === 'queued'
        ? '稼働枠が埋まっているため、Taskをキューに保持しました。'
        : body.replayed
          ? '同じ操作はすでに受け付け済みです。'
          : successMessage ? successMessage
          : '操作を受け付けました。モック処理の観測結果を待っています。');
      await refreshDashboard();
      return true;
    } catch (caught) {
      pendingIntent.current = { path, body: bodyJson, key: idempotencyKey };
      setToast(caught instanceof TypeError ? '接続できませんでした' : caught instanceof Error ? caught.message : '操作に失敗しました');
      // 失敗時もサーバー状態を取り込み、回答ダイアログの expectedVersion が陳腐化して
      // 同じ 409 を無限リトライし続ける状態を防ぐ。入力内容は保持する。
      await refreshDashboard();
      return false;
    } finally {
      setBusy(false);
    }
  }

  // #9: 送信失敗後に画面を閉じ→再開いたとき、保留中の pendingIntent（最後に失敗した
  // 同じリクエスト）から入力内容を復元する。閉じた直後に消えるだけだと #5 の
  // 「入力内容は保持」がモーダル閉じで無意味になるため。他の interaction の開き直しは
  // 常に初期化（他人向けの回答下書きを流用しない）。
  function openInteraction(interaction: Interaction) {
    const answersPath = `/api/v1/interactions/${interaction.id}/answers`;
    const decisionsPath = `/api/v1/interactions/${interaction.id}/decisions`;
    const intent = pendingIntent.current;
    let saved: { answer?: unknown; reason?: unknown } | null = null;
    if (intent && (intent.path === answersPath || intent.path === decisionsPath)) {
      try {
        saved = JSON.parse(intent.body) as { answer?: unknown; reason?: unknown };
      } catch {
        saved = null;
      }
    }
    setSelectedOption('');
    setWrittenAnswer(intent?.path === answersPath ? String(saved?.answer ?? '') : '');
    setDecisionReason(intent?.path === decisionsPath ? String(saved?.reason ?? '') : '');
    setActiveInteractionId(interaction.id);
  }

  async function submitQuestion() {
    if (!activeInteraction) return;
    const answer = writtenAnswer.trim() || selectedOption;
    if (!answer) {
      setToast('選択肢を選ぶか、回答を入力してください。');
      return;
    }
    const accepted = await submitAction(`/api/v1/interactions/${activeInteraction.id}/answers`, {
      expectedVersion: activeInteraction.version,
      answer,
    });
    if (accepted) setActiveInteractionId(null);
  }

  async function submitDecision(decision: 'allow' | 'deny') {
    if (!activeInteraction) return;
    const accepted = await submitAction(`/api/v1/interactions/${activeInteraction.id}/decisions`, {
      expectedVersion: activeInteraction.version,
      decision,
      reason: decisionReason,
    });
    if (accepted) setActiveInteractionId(null);
  }

  // HR13（#61）: 実行前なら承認を取り消せる。開くときに失敗再試行（pendingIntent）から理由を復元する。
  function openApprovalRevocation(approval: Approval) {
    const path = `/api/v1/approvals/${approval.id}/revocations`;
    const intent = pendingIntent.current;
    let saved: { reason?: unknown } | null = null;
    if (intent && intent.path === path) {
      try {
        saved = JSON.parse(intent.body) as { reason?: unknown };
      } catch {
        saved = null;
      }
    }
    setRevokeReason(typeof saved?.reason === 'string' ? saved.reason : '');
    setActiveApprovalId(approval.id);
  }

  async function submitRevoke(approval: Approval) {
    const accepted = await submitAction(
      `/api/v1/approvals/${approval.id}/revocations`,
      { reason: revokeReason },
      '承認を取り消しました。対象Toolは実行されません。',
    );
    if (accepted) setActiveApprovalId(null);
  }

  const activeCount = data?.slots.filter((slot) => slot.session !== null).length ?? 0;
  const pendingCount = data?.interactions.length ?? 0;
  const queuedCount = data?.tasks.filter((task) => task.status === 'queued').length ?? 0;
  const staleCount = data?.slots.filter((slot) => slot.session && Date.now() - new Date(slot.session.lastSyncedAt).getTime() > 60000).length ?? 0;
  const visibleNavItems = data?.actorRole === 'approver' ? [...navItems, adminNavItem] : navItems;
  const title = visibleNavItems.find((item) => item.id === view)?.label ?? 'ダッシュボード';

  if (loading && !data) {
    return <div className="loading-state" role="status"><LoaderCircle size={19} className="spin" /> 接続状態を確認しています…</div>;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="メインナビゲーション">
        <div className="brand">
          <div className="brand-mark"><PanelsTopLeft size={18} strokeWidth={2.2} /></div>
          <div><div className="brand-name">AgentStack</div><div className="brand-sub">AI CONTROL ROOM</div></div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="nav-list">
          {visibleNavItems.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${view === id ? 'active' : ''}`} onClick={() => setView(id)} aria-current={view === id ? 'page' : undefined}>
              <Icon size={16} strokeWidth={1.8} /> <span>{label}</span>
              {id === 'overview' && pendingCount > 0 && <span className="nav-count">{pendingCount}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="workspace-box">
            <div className="workspace-title">Local workspace</div>
            <div className="workspace-meta"><span className="workspace-dot" /> 5つの管理枠</div>
          </div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="breadcrumb">AgentStack <span aria-hidden="true">/</span> <strong>{title}</strong></div>
          <div className="topbar-right">
            <div className="connection-pill"><span className="connection-dot" /> MOCK · ローカル</div>
            <div className="actor-pill"><span className="avatar">開</span>{data?.identity ?? 'ローカル開発ユーザー'}</div>
          </div>
        </header>

        <main className="content">
          {error && <div className="error-banner" role="alert"><span><AlertCircle size={14} /> {error}</span><button className="button" onClick={() => void refreshDashboard()}>再試行</button></div>}
          <div className="page-heading">
            <div>
              <p className="eyebrow">運用センター / 5枠コントロール</p>
              <h1>{title}</h1>
              <p className="heading-note">各セッションの状態と、人の判断が必要な項目を確認できます。</p>
            </div>
            <div className="heading-actions">
              <span className="connection-pill" title={streamConnected ? 'イベントストリームに接続中' : '定期更新で状態を確認中'}>
                <span className="connection-dot" />{streamConnected ? '同期中' : '定期同期'}
              </span>
              <button className="icon-button" aria-label="最新状態に更新" title="更新" onClick={() => void refreshDashboard()}><RefreshCw size={15} /></button>
            </div>
          </div>

          {(view === 'overview' || view === 'sessions') && (
            <section className="metric-strip" aria-label="運用サマリー">
              <Metric label="管理枠" value="05" hint="システム上限" />
              <Metric label="実行中" value={`${String(activeCount).padStart(2, '0')} / 05`} hint="未解放セッション" />
              <Metric label="要対応" value={String(pendingCount).padStart(2, '0')} hint="回答・判断待ち" />
              <Metric label="データ鮮度" value={staleCount ? `${staleCount}件` : '良好'} hint={staleCount ? '最終同期から1分超' : '最終同期から1分以内'} />
            </section>
          )}

          {(view === 'overview' || view === 'tasks') && (
            <section className="section" aria-labelledby="attention-heading">
              <div className="section-heading">
                <div>
                  <h2 className="section-title" id="attention-heading"><ShieldAlert size={15} color="#a96211" /> 要対応キュー <span className="section-count">{pendingCount}</span></h2>
                  <p className="section-subtitle">質問への回答と、権限・予算の判断は別々に記録されます。</p>
                </div>
              </div>
              {data?.interactions.length ? (
                <div className="queue-list">
                  {data.interactions.map((interaction) => <InteractionCard key={interaction.id} interaction={interaction} onOpen={openInteraction} />)}
                </div>
              ) : <div className="empty-state">対応が必要な項目はありません。</div>}
              {!!data?.approvals.length && (
                <div className="queue-list" style={{ marginTop: 13 }}>
                  <p className="section-subtitle">承認済み・実行前の Tool。実行が始まる前なら取り消せます（HR13）。</p>
                  {data.approvals.map((approval) => <ApprovalCard key={approval.id} approval={approval} onOpen={openApprovalRevocation} />)}
                </div>
              )}
            </section>
          )}

          {(view === 'overview' || view === 'sessions') && (
            <section className="section" aria-labelledby="slots-heading">
              <div className="section-heading">
                <div>
                  <h2 className="section-title" id="slots-heading"><Command size={15} color="#176f5b" /> エージェント枠</h2>
                  <p className="section-subtitle">各枠につき未解放セッションは最大1件。{usageSummaryLine(data?.usage)}</p>
                </div>
                <span className="text-link"><Database size={13} /> DB永続化</span>
              </div>
              {data?.slots.length ? (
                <div className="slot-grid">
                  {data.slots.map((slot) => <SlotCard key={slot.slotNumber} slot={slot} onOpen={() => setActiveSlotNumber(slot.slotNumber)} />)}
                </div>
              ) : <div className="empty-state">枠データを取得できません。</div>}
            </section>
          )}

          {(view === 'overview' || view === 'tasks') && (
            <div className="section lower-grid">
              <TasksPanel tasks={data?.tasks ?? []} slots={data?.slots ?? []} busy={busy} onStart={(task) => void submitAction(`/api/v1/tasks/${task.id}/start`, {})} onReview={(task, result) => void submitAction(`/api/v1/tasks/${task.id}/reviews`, {
                result,
                evidence: result === 'pass' ? '受入条件を画面で確認（デモ）' : '受入条件を満たさないため差戻し（デモ）',
              }, result === 'pass' ? 'Taskを検証合格として記録しました。' : 'Taskを差戻しとして記録しました。')} />
              {view === 'overview' && <ActivityPanel events={data?.events ?? []} audits={data?.audits ?? []} onOpenSession={(id) => {
                const slot = data?.slots.find((item) => item.session?.id === id);
                if (slot) setActiveSlotNumber(slot.slotNumber);
              }} />}
            </div>
          )}

          {view === 'workflow' && <WorkflowPanel artifacts={data?.artifacts ?? []} busy={busy} onSubmit={(path, payload, message) => submitAction(path, payload, message)} />}

          {view === 'activity' && <section className="section"><ActivityPanel events={data?.events ?? []} audits={data?.audits ?? []} onOpenSession={(id) => {
            const slot = data?.slots.find((item) => item.session?.id === id);
            if (slot) setActiveSlotNumber(slot.slotNumber);
          }} /></section>}

          {view === 'admin' && (data?.actorRole === 'approver'
            ? <div style={{ display: 'grid', gap: 16 }}><AdminTtlPanel /><AdminBudgetPanel /><AdminSettingsPanel /><SessionsPanel /></div>
            : <div className="empty-state">管理者ロールが必要な画面です。</div>)}

          <div className="footer-note"><span><Sparkles size={11} /> すべてデモデータ · 外部サービスには接続していません</span><span>時刻表示: Asia/Tokyo · {streamConnected ? 'SSE接続中' : '15秒ごとに再取得'}</span></div>
        </main>
      </div>

      {activeInteraction && <InteractionDialog
        interaction={activeInteraction}
        selectedOption={selectedOption}
        onSelect={setSelectedOption}
        writtenAnswer={writtenAnswer}
        onWrite={setWrittenAnswer}
        reason={decisionReason}
        onReason={setDecisionReason}
        onClose={() => setActiveInteractionId(null)}
        onSubmitQuestion={submitQuestion}
        onDecision={submitDecision}
        busy={busy}
      />}
      {activeApproval && <RevokeDialog
        approval={activeApproval}
        reason={revokeReason}
        onReason={setRevokeReason}
        onClose={() => setActiveApprovalId(null)}
        onSubmit={() => { void submitRevoke(activeApproval); }}
        busy={busy}
      />}
      {activeSlot && <SessionDialog
        slot={activeSlot}
        events={data?.events.filter((event) => event.sessionId === activeSlot.session?.id) ?? []}
        onClose={() => setActiveSlotNumber(null)}
        onComplete={() => {
          const sessionId = activeSlot.session?.id;
          if (!sessionId) return;
          void submitAction(`/api/v1/sessions/${sessionId}/complete`, {}).then((ok) => {
            if (ok) setActiveSlotNumber(null);
          });
        }}
        toolCalls={data?.toolCalls.filter((call) => call.sessionId === activeSlot.session?.id) ?? []}
        onProposeTool={(faultInjection) => activeSlot.session && void submitAction(`/api/v1/sessions/${activeSlot.session.id}/tool-calls`, {
          toolName: 'mock_ticket_update',
          arguments: { ticketId: 'DEMO-101', status: 'done', comment: 'デモ: 実装完了' },
          faultInjection,
        }, 'Tool実行の承認要求を作成しました。要対応キューで判断してください。')}
        onReconcile={(call) => void submitAction(`/api/v1/tool-calls/${call.id}/reconcile`, {}, '結果不明のTool実行を照合しました。再送はしていません。')}
        onRefresh={refreshDashboard}
        busy={busy}
      />}
      {toast && <div className="toast" role="status"><Check size={15} />{toast}</div>}
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return <div className="metric"><div className="metric-label">{label}</div><div className="metric-value-row"><span className="metric-value">{value}</span><span className="metric-hint">{hint}</span></div></div>;
}

function InteractionCard({ interaction, onOpen }: { interaction: Interaction; onOpen: (value: Interaction) => void }) {
  const isQuestion = interaction.kind === 'question';
  const Icon = isQuestion ? CircleHelp : interaction.kind === 'permission' ? ShieldCheck : ArrowUpRight;
  return (
    <article className={`queue-item ${isQuestion ? 'kind-question' : ''}`}>
      <div className="queue-icon"><Icon size={16} /></div>
      <div className="queue-copy">
        <div className="queue-title-row"><h3 className="queue-title">{interaction.title}</h3><span className="kind-label">{isQuestion ? '質問' : interaction.kind === 'permission' ? '権限判断' : '予算判断'}</span></div>
        <div className="queue-meta"><span>枠 {String(interaction.slotNumber).padStart(2, '0')} · {interaction.roleLabel}</span><span>{interaction.taskTitle ?? 'タスク未割当'}</span><span>期限 {formatTime(interaction.expiresAt)}</span></div>
        <p className="queue-prompt">{interaction.prompt}</p>
      </div>
      <div className="queue-action">
        <button className="button" disabled={interaction.state === 'responding'} onClick={() => onOpen(interaction)}>
          {interaction.state === 'responding' ? <><LoaderCircle size={13} />処理中</> : <>{isQuestion ? '回答する' : '判断する'}<ChevronRight size={13} /></>}
        </button>
      </div>
    </article>
  );
}

function ApprovalCard({ approval, onOpen }: { approval: Approval; onOpen: (value: Approval) => void }) {
  return (
    <article className="queue-item">
      <div className="queue-icon"><ShieldCheck size={16} /></div>
      <div className="queue-copy">
        <div className="queue-title-row"><h3 className="queue-title">{approval.toolName}</h3><span className="kind-label">取り消し可能</span></div>
        <div className="queue-meta"><span>枠 {String(approval.slotNumber).padStart(2, '0')} · {approval.roleLabel}</span><span>{approval.taskTitle ?? 'タスク未割当'}</span><span>承認 digest {approval.actionDigest.slice(0, 12)}</span></div>
        <p className="queue-prompt">承認済みですが、まだ実行されていません。実行前に取り消すことができます。</p>
      </div>
      <div className="queue-action">
        <button className="button danger" onClick={() => onOpen(approval)}>取り消す<ChevronRight size={13} /></button>
      </div>
    </article>
  );
}

function RevokeDialog({ approval, reason, onReason, onClose, onSubmit, busy }: {
  approval: Approval;
  reason: string;
  onReason: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
  busy: boolean;
}) {
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="revoke-dialog-title">
        <div className="dialog-header"><div><h2 className="dialog-title" id="revoke-dialog-title">承認の取り消し</h2><p className="dialog-subtitle">{approval.toolName} · 承認 digest {approval.actionDigest.slice(0, 12)}</p></div><button className="icon-button" aria-label="閉じる" onClick={onClose}><X size={15} /></button></div>
        <div className="dialog-body">
          <p className="dialog-prompt">取り消すと対象の Tool 実行は拒否として記録され、実行されません。取り消しは承認者本人のみ行えます。</p>
          <div className="detail-list">
            <div className="detail-row"><span className="detail-label">Tool呼び出し</span><span className="detail-value">{approval.toolCallId}</span></div>
            <div className="detail-row"><span className="detail-label">対象Task</span><span className="detail-value">{approval.taskTitle ?? '未割当'}</span></div>
            <div className="detail-row"><span className="detail-label">承認期限</span><span className="detail-value">{formatTime(approval.expiresAt)} · Asia/Tokyo</span></div>
          </div>
          <div style={{ marginTop: 17 }}>
            <label className="field-label" htmlFor="revoke-reason">取り消し理由（必須）</label>
            <textarea id="revoke-reason" className="textarea" value={reason} onChange={(event) => onReason(event.target.value)} placeholder="取り消しの根拠" maxLength={1000} />
            <p className="dialog-note">理由は監査イベントに記録されます。実行が始まった後の取り消しは拒否されます。</p>
          </div>
        </div>
        <div className="dialog-footer dialog-footer-spread">
          <button className="button" onClick={onClose} disabled={busy}>キャンセル</button>
          <button className="button danger" onClick={onSubmit} disabled={busy || reason.trim() === ''}><X size={13} />取り消しを確定</button>
        </div>
      </section>
    </div>
  );
}

function SlotCard({ slot, onOpen }: { slot: Slot; onOpen: () => void }) {
  const state = slot.session?.state;
  const statusClass = state ?? 'idle';
  return (
    <article className="slot-card" data-state={statusClass} role="button" tabIndex={0} onClick={onOpen} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(); } }} aria-label={`枠${slot.slotNumber} ${slot.label}のセッション詳細`}>
      <div className="slot-card-top">
        <div className="slot-number">{String(slot.slotNumber).padStart(2, '0')}</div>
        <div className="slot-name-wrap">
          <div className="slot-name-row"><span className="slot-name">{slot.label}</span><span className={`state-chip ${statusClass}`}>{state ? statusLabel(state) : '空き'}</span></div>
          <div className="slot-provider">{slot.provider === 'genspark_manual' ? 'Genspark · 手動確認' : 'MockAdapter · デモ'}</div>
        </div>
      </div>
      <div className="slot-task">
        <div className="slot-task-label">担当タスク</div>
        <div className="slot-task-title">{slot.task?.title ?? '割当なし · 起動可能'}</div>
      </div>
      <div className="slot-card-footer"><span>{slot.session ? `最終応答 ${timeAgo(slot.session.lastResponseAt)}` : '費用 未取得'}</span><strong>{slot.session ? `同期 ${timeAgo(slot.session.lastSyncedAt)}` : '空き枠'}</strong></div>
    </article>
  );
}

function TasksPanel({ tasks, slots, busy, onStart, onReview }: { tasks: Task[]; slots: Slot[]; busy: boolean; onStart: (task: Task) => void; onReview: (task: Task, result: 'pass' | 'fail') => void }) {
  return (
    <section className="panel" aria-labelledby="tasks-heading">
      <div className="panel-heading"><h2 className="panel-title" id="tasks-heading"><ListTodo size={14} /> Task状況</h2><span className="metric-hint">{tasks.length}件</span></div>
      <div className="panel-body">
        {tasks.length ? tasks.map((task) => (
          <div className="task-row" key={task.id}>
            <div><div className="task-title" title={task.title}>{task.title}</div><div className="task-meta">{task.assigneeSlot ? `枠 ${String(task.assigneeSlot).padStart(2, '0')}` : '担当未割当'} · 優先度 {task.priority} · {formatTime(task.updatedAt)}{task.dependsOn.length ? ` · 依存 ${task.dependsOn.length}件` : ''}{task.blockedReason === 'upstream_changed' ? ' · 上流成果物が変更されました' : ''}</div></div>
            {task.status === 'review_pending' ? (
              <span className="manual-actions"><button className="button" disabled={busy} onClick={() => onReview(task, 'pass')}><Check size={13} />合格</button><button className="button" disabled={busy} onClick={() => onReview(task, 'fail')}>差戻し</button></span>
            ) : ['queued', 'changes_requested'].includes(task.status) ? (
              <span className="manual-actions">{task.status === 'changes_requested' && <span className="task-state blocked">{taskLabels.changes_requested}</span>}{task.assigneeRole && !slots.some((slot) => slot.mode === 'mock' && slot.role === task.assigneeRole) && <span className="task-state blocked" title="役割に対応するモック稼働枠がありません。空いているモック枠でその役割の定義版により実行する正式方針（B・ユーザー決定 2026-11-27・設計書 P09）です。不一致は監査イベントに roleMatched=false として記録されます。">割当 {task.assigneeRole} · 役割不一致 · 正式方針</span>}<button className="button" disabled={busy} onClick={() => onStart(task)} title={slots.every((slot) => slot.session) ? '枠が埋まっている場合も、サーバー側でキューに保持します' : '利用可能な枠で開始'}><ArrowDownRight size={13} />{slots.every((slot) => slot.session) ? 'キュー' : '開始'}</button></span>
            ) : <span className={`task-state ${task.status}`}>{taskLabels[task.status] ?? task.status}</span>}
          </div>
        )) : <div className="empty-state">Taskはありません。</div>}
      </div>
    </section>
  );
}

function ActivityPanel({ events, audits, onOpenSession }: { events: TimelineEvent[]; audits: AuditEvent[]; onOpenSession: (id: string) => void }) {
  const records = [
    ...events.map((event) => ({
      key: `event-${event.id}`,
      kind: event.kind,
      summary: event.summary,
      createdAt: event.createdAt,
      detail: `${event.roleLabel} · ${event.source === 'manual' ? '手動確認' : 'セッションイベント'}`,
      sessionId: event.sessionId,
      audit: false,
    })),
    ...audits.map((event) => ({
      key: `audit-${event.id}`,
      kind: 'audit',
      summary: ({
        answer_submitted: '回答を受け付け',
        approval_decision_submitted: '人間の承認判断を受け付け',
        mock_task_start_requested: 'モックTask開始を要求',
        task_kept_queued: '稼働枠なしのためTaskをキューに保持',
        mock_session_completion_requested: 'モック終了の確認を要求',
        mock_delivery_observed: 'モック処理の結果を観測',
      } as Record<string, string>)[event.action] ?? event.action,
      createdAt: event.createdAt,
      detail: `${event.actorId} · ${event.targetId}`,
      sessionId: undefined,
      audit: true,
    })),
  ].sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());

  return (
    <section className="panel" aria-labelledby="activity-heading">
      <div className="panel-heading"><h2 className="panel-title" id="activity-heading"><Activity size={14} /> 最近のアクティビティ</h2><span className="metric-hint">監査対象イベント</span></div>
      <div className="panel-body">
        {records.length ? records.slice(0, 8).map((event) => {
          const Icon = event.audit ? ShieldCheck : eventIcons[event.kind] ?? FileCheck2;
          const content = <><span className="activity-icon"><Icon size={13} /></span><span className="activity-copy"><span className="activity-message">{event.summary}</span><span className="activity-meta"><span>{formatTime(event.createdAt)} · {event.detail}</span><span>{event.audit ? '監査ログ' : 'デモデータ'}</span></span></span></>;
          return event.sessionId
            ? <button className="activity-row activity-button" key={event.key} onClick={() => onOpenSession(event.sessionId!)}>{content}<ChevronRight size={13} className="activity-arrow" /></button>
            : <div className="activity-row" key={event.key}>{content}</div>;
        }) : <div className="empty-state">イベントはありません。</div>}
      </div>
    </section>
  );
}

function InteractionDialog({
  interaction, selectedOption, onSelect, writtenAnswer, onWrite, reason, onReason, onClose,
  onSubmitQuestion, onDecision, busy,
}: {
  interaction: Interaction;
  selectedOption: string;
  onSelect: (value: string) => void;
  writtenAnswer: string;
  onWrite: (value: string) => void;
  reason: string;
  onReason: (value: string) => void;
  onClose: () => void;
  onSubmitQuestion: () => void;
  onDecision: (value: 'allow' | 'deny') => void;
  busy: boolean;
}) {
  const isQuestion = interaction.kind === 'question';
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
        <div className="dialog-header"><div><h2 className="dialog-title" id="dialog-title">{interaction.title}</h2><p className="dialog-subtitle">枠 {String(interaction.slotNumber).padStart(2, '0')} · {interaction.roleLabel} · 要求 v{interaction.version}</p></div><button className="icon-button" aria-label="閉じる" onClick={onClose}><X size={15} /></button></div>
        <div className="dialog-body">
          <p className="dialog-prompt">{interaction.prompt}</p>
          <div className="detail-list">
            <div className="detail-row"><span className="detail-label">対象Task</span><span className="detail-value">{interaction.taskTitle ?? '未割当'}</span></div>
            <div className="detail-row"><span className="detail-label">要求期限</span><span className="detail-value">{formatTime(interaction.expiresAt)} · Asia/Tokyo</span></div>
            <div className="detail-row"><span className="detail-label">回答状態</span><span className="detail-value">{interaction.state === 'open' ? '未回答' : '処理中'}</span></div>
          </div>
          {isQuestion ? <div style={{ marginTop: 17 }}>
            {!!interaction.options.length && <fieldset className="option-list"><legend className="field-label">選択肢</legend>{interaction.options.map((option) => <button type="button" className={`option-button ${selectedOption === option ? 'selected' : ''}`} key={option} onClick={() => onSelect(option)} aria-pressed={selectedOption === option}><span className="option-radio" />{option}</button>)}</fieldset>}
            <label className="field-label" htmlFor="question-answer">自由入力</label><textarea id="question-answer" className="textarea" value={writtenAnswer} onChange={(event) => onWrite(event.target.value)} placeholder="回答を入力" maxLength={4000} />
            <p className="dialog-note">質問への回答として記録します。権限・予算の承認には使用されません。</p>
          </div> : <div style={{ marginTop: 17 }}>
            <label className="field-label" htmlFor="decision-reason">判断理由（任意）</label><textarea id="decision-reason" className="textarea" value={reason} onChange={(event) => onReason(event.target.value)} placeholder="判断の根拠" maxLength={1000} />
            <p className="dialog-note">人間の判断を記録します。モックセッションへの反映を確認するまで処理中として表示します。</p>
          </div>}
        </div>
        <div className="dialog-footer dialog-footer-spread">
          <button className="button" onClick={onClose} disabled={busy}>キャンセル</button>
          {isQuestion ? <button className="button primary" onClick={onSubmitQuestion} disabled={busy}><MessageCircleQuestion size={14} />回答を送信</button> : <span style={{ display: 'flex', gap: 8 }}>
            <button className="button danger" onClick={() => onDecision('deny')} disabled={busy}><X size={13} />{interaction.kind === 'budget' ? '増額しない' : '拒否'}</button>
            <button className="button primary" onClick={() => onDecision('allow')} disabled={busy}><ShieldCheck size={14} />{interaction.options[0] ?? '許可する'}</button>
          </span>}
        </div>
      </section>
    </div>
  );
}

function SessionDialog({ slot, events, onClose, onComplete, toolCalls, onProposeTool, onReconcile, onRefresh, busy }: {
  slot: Slot;
  events: TimelineEvent[];
  onClose: () => void;
  onComplete: () => void;
  toolCalls: ToolCall[];
  onProposeTool: (faultInjection: 'none' | 'outcome_unknown') => void;
  onReconcile: (call: ToolCall) => void;
  onRefresh: () => Promise<DashboardData | null>;
  busy: boolean;
}) {
  const session = slot.session;
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="session-dialog-title">
        <div className="dialog-header"><div><h2 className="dialog-title" id="session-dialog-title">枠 {String(slot.slotNumber).padStart(2, '0')} · {slot.label}</h2><p className="dialog-subtitle">MockAdapter · デモデータ</p></div><button className="icon-button" aria-label="閉じる" onClick={onClose}><X size={15} /></button></div>
        <div className="dialog-body">
          <div className="detail-list">
            <div className="detail-row"><span className="detail-label">セッション</span><span className="detail-value">{session?.id ?? '未起動'}</span></div>
            <div className="detail-row"><span className="detail-label">状態</span><span className="detail-value">{session ? statusLabel(session.state) : '空き枠'}</span></div>
            <div className="detail-row"><span className="detail-label">担当Task</span><span className="detail-value">{slot.task?.title ?? '割当なし'}</span></div>
            <div className="detail-row"><span className="detail-label">開始時刻</span><span className="detail-value">{formatTime(session?.startedAt)} · Asia/Tokyo</span></div>
            <div className="detail-row"><span className="detail-label">Agent定義</span><span className="detail-value">{session?.definitionVersion ? `v${session.definitionVersion} · ${session.model ?? 'モデル未記録'}` : '未記録'}</span></div>
            <div className="detail-row"><span className="detail-label">入力成果物版</span><span className="detail-value">{session?.inputArtifactVersionId ?? 'なし（デモ初期データ）'}</span></div>
            <div className="detail-row"><span className="detail-label">利用量</span><span className="detail-value">{toolCalls.length ? `Tool ${toolCalls.length} 件（成功 ${toolCalls.filter((call) => call.state === 'succeeded').length}）・token/費用は未取得` : '未取得（ローカル計測なし）'}</span></div>
          </div>
          {session && (toolCalls.length > 0 || session.allowedTools.includes('mock_ticket_update')) && (
            <section className="manual-handoff" aria-labelledby="tool-calls-heading">
              <div className="section-heading"><h3 className="section-title" id="tool-calls-heading"><ShieldCheck size={14} /> 承認付きTool（模擬）</h3><span className="kind-label">外部送信なし</span></div>
              {toolCalls.length ? <div className="panel-body">{toolCalls.map((call) => (
                <div className="task-row" key={call.id}>
                  <div><div className="task-title">{call.toolName} · {call.arguments.ticketId} → {call.arguments.status}</div><div className="task-meta">{toolCallLabels[call.state] ?? call.state} · digest {call.actionDigest.slice(0, 12)}</div></div>
                  {call.state === 'outcome_unknown' && <button className="button" disabled={busy} onClick={() => onReconcile(call)}>照合する</button>}
                </div>
              ))}</div> : <div className="empty-state">Tool実行の提案はありません。</div>}
              {session.state === 'running' && session.allowedTools.includes('mock_ticket_update') && <div className="manual-actions">
                <button className="button" disabled={busy} onClick={() => onProposeTool('none')}>Tool実行を提案</button>
                <button className="button" disabled={busy} onClick={() => onProposeTool('outcome_unknown')}>結果不明を注入して提案</button>
              </div>}
            </section>
          )}
          {slot.mode === 'manual' && session && <ManualHandoffPanel sessionId={session.id} handoff={slot.manualHandoff} onRefresh={onRefresh} />}
          <div className="section-heading" style={{ marginTop: 19 }}><h3 className="section-title"><Activity size={14} /> イベント時系列</h3><span className="kind-label">公開イベント</span></div>
          {events.length ? <div className="panel-body">{events.map((event) => <div className="activity-row" key={event.id}><span className="activity-icon"><CheckCheck size={13} /></span><span className="activity-copy"><span className="activity-message">{event.summary}</span><span className="activity-meta">{formatTime(event.createdAt)} · {event.source === 'manual' ? '手動確認' : 'デモデータ'}</span></span></div>)}</div> : <div className="empty-state">このセッションのイベントはまだありません。</div>}
          <p className="dialog-note">終了操作はモックセッション専用です。DBに終了根拠が記録されるまでは、この枠を再利用しません。</p>
        </div>
        <div className="dialog-footer dialog-footer-spread"><button className="button" onClick={onClose}>閉じる</button>{slot.mode === 'mock' && session && !['completed', 'cancelled', 'cancel_requested'].includes(session.state) && !toolCalls.some((call) => call.state === 'outcome_unknown') && <button className="button danger" onClick={onComplete} disabled={busy}><CheckCheck size={14} />モック終了を記録</button>}</div>
      </section>
    </div>
  );
}

// #15: 同じ 409 でも原因が違えば対応が違い、CAS 競合のような「取り込み」誘導は他の原因に
// は誤り。サーバーの wire メッセージ（contracts/manual-handoff.ts で管理）を受け取り、
// ここで原因別の日本語 notice に翻訳する。
const MANUAL_HANDOFF_CAS_NOTICE =
  '表示中の稿がサーバー版より古いため保存が拒否されました。ページのリロードは不要です。上に表示された「サーバー上の最新の稿」を取り込んでから保存し直してください。';
const MANUAL_HANDOFF_UI_NOTICES: Record<string, string> = {
  [MANUAL_HANDOFF_MESSAGES.sessionNotFound]: '対象セッションが見つかりません。開始前か、整理済みかもしれません。',
  [MANUAL_HANDOFF_MESSAGES.released]: 'このセッションは解放済みのため、返信案を保存できません。',
  [MANUAL_HANDOFF_MESSAGES.unsupported]: 'この枠は手動ハンドオフの対象外です。',
  [MANUAL_HANDOFF_MESSAGES.draftChanged]: '稿の内容が変更されています。現在の稿を保存してからコピー・反映申告を行ってください。',
  [MANUAL_HANDOFF_MESSAGES.notCopied]: 'コピー済みの稿のみ反映申告できます。先にコピーしてください。',
  [MANUAL_HANDOFF_MESSAGES.conflictKeyReuse]: 'この操作は別の内容で送信済みです。入力内容を確認し、新しい操作として実行してください。',
};

function ManualHandoffPanel({ sessionId, handoff, onRefresh }: { sessionId: string; handoff: Slot['manualHandoff']; onRefresh: () => Promise<DashboardData | null> }) {
  const [draft, setDraft] = useState(handoff?.draftText ?? '');
  const [version, setVersion] = useState(handoff?.version ?? 0);
  const [savedText, setSavedText] = useState(handoff?.draftText ?? '');
  const [copiedAt, setCopiedAt] = useState(handoff?.copiedAt ?? null);
  const [reportedAt, setReportedAt] = useState(handoff?.reportedAppliedAt ?? null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [incoming, setIncoming] = useState<ManualHandoffSnapshot | null>(null);
  const isSaved = draft.trim().length > 0 && draft === savedText;
  const pendingIntent = useRef<{ body: string; key: string } | null>(null);
  const syncedVersion = useRef(handoff?.version ?? 0);
  const dismissedVersion = useRef<number | null>(null);

  // プロップの参照が入れ替わっても内容は同一というサーバー稿スナップショットとして扱う。
  const serverSnapshot = useMemo<ManualHandoffSnapshot | null>(() => handoff ? {
    draftText: handoff.draftText,
    savedAt: handoff.savedAt ?? null,
    copiedAt: handoff.copiedAt ?? null,
    reportedAppliedAt: handoff.reportedAppliedAt ?? null,
    version: handoff.version,
  } : null, [handoff?.draftText, handoff?.savedAt, handoff?.copiedAt, handoff?.reportedAppliedAt, handoff?.version]);

  // 表示中の稿に紐づく版がサーバー版に遅れている間、sync は競合を解決し続ける：
  // 未保存編集がなければ稿も版もサーバー稿へ揃え、未保存編集があればサーバー稿を
  // preview として取り込み待ちにする。version を未保存編集から切り離して前進させると
  // 表示中の旧稿で newest 版を書き込む last-write-wins に、版を進めないと
  // 409「Handoff changed」が恒久化するため、常に稿と版を一体で進める。
  // 破棄（「自分の稿を保持」）は dismissedVersion として記録し、同一版の間だけ沈黙する。
  // preview を消したままにすると書き込めない版で保存し続けるしかなく 409 が恒久化
  // するので、破棄が解けたら（409 受信時など）必ず再表面化する。
  useEffect(() => {
    const result = syncManualHandoff({
      editor: { draft, savedText, version },
      server: serverSnapshot,
      syncedVersion: syncedVersion.current,
      dismissedVersion: dismissedVersion.current,
    });
    syncedVersion.current = result.syncedVersion;
    if (result.applied) {
      setDraft(result.applied.draftText);
      setSavedText(result.applied.draftText);
      setVersion(result.applied.version);
      setCopiedAt(result.applied.copiedAt);
      setReportedAt(result.applied.reportedAppliedAt);
      setIncoming(null);
    } else if (result.incoming) {
      // サーバー稿は useMemo で参照が安定するため、同じ preview の再設定は再渲染しない。
      setIncoming(result.incoming);
    }
    if (result.notice) setNotice(result.notice);
  }, [draft, savedText, version, serverSnapshot]);

  // 未保存編集を失わないことをユーザーに明示したうえで、稿・版・表示状態をサーバー稿へ揃える。
  function takeIncoming() {
    if (!incoming) return;
    const adopted = adoptManualHandoff(incoming);
    syncedVersion.current = Math.max(syncedVersion.current, adopted.editor.version);
    dismissedVersion.current = null;
    setDraft(adopted.editor.draft);
    setSavedText(adopted.editor.savedText);
    setVersion(adopted.editor.version);
    setCopiedAt(adopted.applied.copiedAt);
    setReportedAt(adopted.applied.reportedAppliedAt);
    setIncoming(null);
    setNotice('他ウィンドウの稿を取り込みました。内容を確認して保存してください。');
  }

  // 破棄は「その版を見た」という記録として残す。以後の sync は同一版にのみ沈黙し、
  // 上位版が来たら再表面化する。破棄したまま保存すれば 409 で、その時に preview が
  // 戻るため再読み込みは不要。
  function dismissIncoming() {
    if (!incoming) return;
    dismissedVersion.current = incoming.version;
    setIncoming(null);
    setNotice(MANUAL_HANDOFF_DISMISSED_NOTICE);
  }

  async function submit(action: 'save' | 'copy' | 'report_applied') {
    if (!draft.trim()) {
      setNotice('返信案を入力してください。');
      return;
    }
    const bodyJson = JSON.stringify({ sessionId, action, expectedVersion: version, draftText: draft });
    const intent = pendingIntent.current;
    const idempotencyKey = intent && intent.body === bodyJson ? intent.key : crypto.randomUUID();
    setBusy(true);
    try {
      if (action === 'copy') await navigator.clipboard.writeText(draft);
      const response = await fetch('/api/v1/manual-handoffs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: bodyJson,
      });
      const result = await response.json();
      if (!response.ok) {
        const failure = new Error(result.error ?? '手動ハンドオフを保存できません') as Error & { status: number };
        failure.status = response.status;
        throw failure;
      }
      pendingIntent.current = null;
      // 書き込み成功時は、表示している稿に対する expectedVersion を必ず最新へ揃える。
      const committed = commitManualHandoff({
        editor: { draft, savedText, version },
        syncedVersion: syncedVersion.current,
        resultVersion: result.version,
      });
      setVersion(committed.editor.version);
      syncedVersion.current = committed.syncedVersion;
      dismissedVersion.current = null;
      setIncoming(null);
      if (action === 'save') {
        setSavedText(draft);
        setCopiedAt(null);
        setReportedAt(null);
        setNotice('返信案をDBへ保存しました。外部へは送信していません。');
      } else if (action === 'copy') {
        setCopiedAt(new Date().toISOString());
        setNotice('クリップボードへコピーしました。配信成功を意味しません。');
      } else {
        setReportedAt(new Date().toISOString());
        setNotice('手動反映を自己申告として記録しました。外部での反映は未確認です。');
      }
    } catch (error) {
      pendingIntent.current = { body: bodyJson, key: idempotencyKey };
      const message = error instanceof Error ? error.message : '手動ハンドオフに失敗しました';
      const status = typeof (error as Error & { status?: unknown }).status === 'number' ? (error as Error & { status: number }).status : 0;
      // #15: 原因判別はクロージャの閉じ込み値では行わない。fetch 中に他ウィンドウが
      // 前進している可能性があり、その場合 render 時点の serverSnapshot は古い。
      // 失敗時にだけ再取得して最新の版で判定する（リロードではなく API 再取得）。
      const refreshed = status >= 400 ? await onRefresh() : null;
      const latest = refreshed?.slots.find((item) => item.session?.id === sessionId)?.manualHandoff ?? null;
      const latestSnapshot: ManualHandoffSnapshot | null = latest ? {
        draftText: latest.draftText,
        savedAt: latest.savedAt ?? null,
        copiedAt: latest.copiedAt ?? null,
        reportedAppliedAt: latest.reportedAppliedAt ?? null,
        version: latest.version,
      } : null;
      dismissedVersion.current = null;
      if (status === 409 && message === MANUAL_HANDOFF_MESSAGES.stale) {
        // CAS 競合：サーバー稿の preview をこの画面に再表面化し（「自分の稿を保持」で
        // 消していても必ず）、取り込みだけで復帰できるよう案内する。
        if (latestSnapshot && latestSnapshot.version > version) {
          setIncoming(latestSnapshot);
          setNotice(MANUAL_HANDOFF_CAS_NOTICE);
        } else {
          setNotice(`${MANUAL_HANDOFF_CAS_NOTICE} ${MANUAL_HANDOFF_STALE_NOTICE}`);
        }
      } else if (status >= 400 && MANUAL_HANDOFF_UI_NOTICES[message]) {
        // 版ずれない原因（解放済み・対象外・手順順等）で「競合・取り込み」 wording を
        // 混ぜず、その場でできる操作だけを案内する。
        setNotice(MANUAL_HANDOFF_UI_NOTICES[message]);
      } else {
        setNotice(message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="manual-handoff" aria-labelledby="manual-handoff-heading">
      <div className="section-heading"><h3 className="section-title" id="manual-handoff-heading"><ClipboardCopy size={14} /> 手動ハンドオフ</h3><span className="kind-label">外部送信なし</span></div>
      <label className="field-label" htmlFor="manual-draft">返信案</label>
      <textarea id="manual-draft" className="textarea" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={4000} placeholder="手動で反映する返信案" />
      {incoming && (
        <div className="manual-conflict" role="status">
          <p className="dialog-note">
            <AlertCircle size={13} /> 他ウィンドウが v{incoming.version} を保存しました。現在の未保存の稿をそのまま保存すると
            409 になるため、取り込んでから編集し直してください。
          </p>
          <label className="field-label" htmlFor="manual-incoming-draft">サーバー上の最新の稿</label>
          <textarea id="manual-incoming-draft" className="textarea" readOnly value={incoming.draftText} rows={4} />
          <div className="manual-actions">
            <button className="button primary" onClick={takeIncoming} disabled={busy}><Check size={13} />取り込む</button>
            <button className="button" onClick={dismissIncoming} disabled={busy}>自分の稿を保持</button>
          </div>
        </div>
      )}
      <div className="manual-actions">
        <button className="button primary" onClick={() => void submit('save')} disabled={busy || !draft.trim()}><Check size={13} />保存</button>
        <button className="button" onClick={() => void submit('copy')} disabled={busy || !isSaved || !!copiedAt}><ClipboardCopy size={13} />コピー</button>
        <button className="button" onClick={() => void submit('report_applied')} disabled={busy || !copiedAt || !!reportedAt}><FileCheck2 size={13} />反映を申告</button>
      </div>
      <p className="dialog-note" role="status">{notice || (reportedAt ? '自己申告済み · 外部未確認' : copiedAt ? `コピー記録 ${formatTime(copiedAt)} · 未送信` : handoff?.savedAt ? `DB保存 ${formatTime(handoff.savedAt)} · v${version}` : 'コピーや自己申告は外部配信の証跡ではありません。')}</p>
    </section>
  );
}

// #9: ダッシュボード↔企画・要件などの view 切替で WorkflowPanel が unmount しても
// 未送信の入力を失わない。サーバー未保存の草稿なので localStorage には書かず、
// ページリロード（ブラウザ再起動相当）では意図的に失う。
const workflowInputDraft = {
  goal: '',
  constraints: '',
  revising: null as string | null,
  revision: '',
};

function WorkflowPanel({ artifacts, busy, onSubmit }: { artifacts: ArtifactVersion[]; busy: boolean; onSubmit: (path: string, payload: object, message: string) => Promise<boolean> }) {
  const [goal, goalState] = useState(workflowInputDraft.goal);
  const [constraints, constraintsState] = useState(workflowInputDraft.constraints);
  const [revising, revisingState] = useState(workflowInputDraft.revising);
  const [revision, revisionState] = useState(workflowInputDraft.revision);
  // 各 setter はモジュール草稿へ write-through し、unmount 後も値を残す。
  const setGoal = (value: string) => { workflowInputDraft.goal = value; goalState(value); };
  const setConstraints = (value: string) => { workflowInputDraft.constraints = value; constraintsState(value); };
  const setRevising = (value: string | null) => { workflowInputDraft.revising = value; revisingState(value); };
  const setRevision = (value: string) => { workflowInputDraft.revision = value; revisionState(value); };
  const latest = artifacts.filter((version, index) => artifacts.findIndex((item) => item.artifactId === version.artifactId) === index);

  // 成功時のみ入力欄をクリアする。失敗時はサーバーが保持している内容をそのまま残し、
  // 同じ Idempotency-Key での再試行が可能な状態を維持する（#5）。
  function submit(path: string, payload: object, message: string, onSuccess: () => void) {
    void onSubmit(path, payload, message).then((ok) => {
      if (ok) onSuccess();
    });
  }

  return (
    <section className="section" aria-labelledby="workflow-heading">
      <div className="section-heading">
        <div>
          <h2 className="section-title" id="workflow-heading"><FileCheck2 size={15} /> 企画・要件・Task</h2>
          <p className="section-subtitle">成果物は版を追加し、人間が承認した最新版だけから次の工程へ進みます。草案は定型のモック生成です。</p>
        </div>
      </div>
      <div className="panel">
        <div className="panel-heading"><h3 className="panel-title">執行役への入力</h3><span className="kind-label">デモ</span></div>
        <div className="panel-body">
          <label className="field-label" htmlFor="executive-goal">目的</label>
          <textarea id="executive-goal" className="textarea" value={goal} onChange={(event) => setGoal(event.target.value)} maxLength={EXECUTIVE_GOAL_MAX} />
          <label className="field-label" htmlFor="executive-constraints">制約</label>
          <textarea id="executive-constraints" className="textarea" value={constraints} onChange={(event) => setConstraints(event.target.value)} maxLength={EXECUTIVE_CONSTRAINTS_MAX} />
          <div className="manual-actions"><button className="button" disabled={busy || !goal.trim()} onClick={() => {
            submit('/api/v1/executive/messages', { goal, constraints }, '企画・業務要求の草案を保存しました。承認してください。', () => {
              setGoal('');
              setConstraints('');
            });
          }}>草案を作成</button></div>
        </div>
      </div>
      {latest.length ? latest.map((version) => (
        <article className="panel" key={version.artifactId} aria-label={`${artifactKindLabels[version.kind]} ${version.title}`} style={{ marginTop: 12 }}>
          <div className="panel-heading"><h3 className="panel-title">{artifactKindLabels[version.kind]} · {version.title}</h3><span className={`task-state ${version.status === 'approved' ? 'completed' : version.status === 'draft' ? 'review_pending' : 'blocked'}`}>v{version.versionNumber} · {artifactStatusLabels[version.status]}</span></div>
          <div className="panel-body">
            <p className="queue-prompt">{version.content.summary}</p>
            {version.content.items.map((item) => <div className="task-meta" key={item}>・{item}</div>)}
            {version.content.assumptions.map((item) => <div className="task-meta" key={item}>仮定: {item}</div>)}
            <div className="task-meta">作成: {version.authorType === 'mock_ai' ? 'モックAI' : '人間'} · {formatTime(version.createdAt)}</div>
            <div className="manual-actions">
              {version.status === 'draft' && <>
                <button className="button" disabled={busy} onClick={() => onSubmit(`/api/v1/artifact-versions/${version.versionId}/decisions`, { decision: 'approve' }, '成果物の版を承認しました。')}><Check size={13} />承認</button>
                <button className="button" disabled={busy} onClick={() => onSubmit(`/api/v1/artifact-versions/${version.versionId}/decisions`, { decision: 'reject' }, '成果物の版を差し戻しました。')}>差戻し</button>
              </>}
              {version.status === 'approved' && version.kind === 'business_requirement' && <button className="button" disabled={busy} onClick={() => onSubmit(`/api/v1/artifact-versions/${version.versionId}/derive`, { target: 'development_requirement' }, '開発要件の草案を作成しました。')}>開発要件を作成（PdM）</button>}
              {version.status === 'approved' && version.kind === 'development_requirement' && <button className="button" disabled={busy} onClick={() => onSubmit(`/api/v1/artifact-versions/${version.versionId}/derive`, { target: 'tasks' }, 'Taskと依存関係を作成しました。')}>Taskを作成（PM）</button>}
              <button className="button" disabled={busy} onClick={() => { setRevising(version.artifactId); setRevision(version.content.summary); }}>改訂版を追加</button>
            </div>
            {revising === version.artifactId && <>
              <label className="field-label" htmlFor={`revision-${version.artifactId}`}>改訂内容</label>
              <textarea id={`revision-${version.artifactId}`} className="textarea" value={revision} onChange={(event) => setRevision(event.target.value)} maxLength={REVISION_SUMMARY_MAX} />
              <div className="manual-actions"><button className="button" disabled={busy || !revision.trim()} onClick={() => {
                submit(`/api/v1/artifacts/${version.artifactId}/versions`, {
                  expectedLatestVersion: version.versionNumber,
                  content: { ...version.content, summary: revision },
                }, '新しい版を追加しました。下流の成果物とTaskは再承認まで止まります。', () => {
                  setRevising(null);
                });
              }}>版を保存</button></div>
            </>}
          </div>
        </article>
      )) : <div className="empty-state" style={{ marginTop: 12 }}>成果物はまだありません。</div>}
    </section>
  );
}
