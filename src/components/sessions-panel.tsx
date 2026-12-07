'use client';

// Issue #85（PO 決定②）: ログイン中セッションの確認と即時失効パネル（approver のみ表示・
// dashboard の admin ビューにマウント）。失効は proxy（src/proxy.ts）により即座に強制される。
import { MonitorSmartphone } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

type SessionRow = {
  id: string;
  userId: string;
  role: 'operator' | 'approver';
  authMethod: 'emergency_password' | 'oidc';
  userAgent: string | null;
  issuedAt: string;
  expiresAt: string;
  current: boolean;
};

const authMethodLabels: Record<SessionRow['authMethod'], string> = {
  emergency_password: '緊急ログイン',
  oidc: 'IdP（OIDC）',
};

const roleLabels: Record<SessionRow['role'], string> = {
  operator: 'Operator',
  approver: 'Approver',
};

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('ja-JP');
}

export function SessionsPanel() {
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/v1/auth/sessions', { cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'セッションを読み込めません');
      setSessions(body.sessions as SessionRow[]);
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '接続できません');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function revoke(session: SessionRow) {
    const warning = session.current
      ? 'これは自分がログイン中のセッションです。失効後は、次の操作や画面移動でログアウトされます。'
      : 'このセッションを即座に失効します。';
    if (!window.confirm(`${warning}\n\nユーザー: ${session.userId}\n方法: ${authMethodLabels[session.authMethod]}\n続行しますか？`)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/v1/auth/sessions/${encodeURIComponent(session.id)}/revoke`, { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : '失効できませんでした');
      setMessage(`セッション ${session.id.slice(0, 8)}… を失効しました。`);
      setError('');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '失効に失敗しました');
    } finally {
      setBusy(false);
    }
  }

  async function revokeAll() {
    if (!window.confirm('現在のセッション以外のすべてのログイン中セッションを即座に失効します（インシデント用）。\n続行しますか？')) return;
    setBusy(true);
    try {
      const response = await fetch('/api/v1/auth/sessions/revoke-all', { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : '失効できませんでした');
      setMessage(`${body.revoked ?? 0} 件のセッションを失効しました（自分自身は除く）。`);
      setError('');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '失効に失敗しました');
    } finally {
      setBusy(false);
    }
  }

  if (loading && !sessions) {
    return <div className="loading-state" role="status">セッションを読み込んでいます…</div>;
  }

  return (
    <section className="section" aria-labelledby="admin-sessions-heading">
      <div className="section-heading">
        <div>
          <h2 className="section-title" id="admin-sessions-heading"><MonitorSmartphone size={15} color="#176f5b" /> ログイン中セッション</h2>
          <p className="section-subtitle">
            Issue #85。失効はサーバー側で即座に強制されます（proxy が検証）。端末情報の確認は PO 決定②に基づく。
          </p>
        </div>
        <div className="manual-actions">
          <button className="button" disabled={busy} onClick={() => void load()}>更新</button>
          <button className="button" disabled={busy} onClick={() => void revokeAll()} title="自分自身を除く全セッションを失効します">
            すべて失効
          </button>
        </div>
      </div>
      {error && <div className="error-banner" role="alert">{error}</div>}
      {message && <div className="empty-state" role="status">{message}</div>}
      <div className="panel-body">
        {sessions && sessions.length === 0 && <p className="empty-state">アクティブなセッションはありません。</p>}
        {sessions && sessions.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>ユーザー</th>
                <th>ロール</th>
                <th>認証方法</th>
                <th>端末（User-Agent）</th>
                <th>発行</th>
                <th>期限</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.id}>
                  <td>
                    {session.userId}
                    {session.current && <span className="pill" style={{ marginLeft: 6 }}>このセッション</span>}
                  </td>
                  <td>{roleLabels[session.role] ?? session.role}</td>
                  <td>{authMethodLabels[session.authMethod] ?? session.authMethod}</td>
                  <td title={session.userAgent ?? undefined} style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {session.userAgent ?? '不明'}
                  </td>
                  <td>{formatTime(session.issuedAt)}</td>
                  <td>{formatTime(session.expiresAt)}</td>
                  <td>
                    <button className="button" disabled={busy} onClick={() => void revoke(session)}>失効</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
