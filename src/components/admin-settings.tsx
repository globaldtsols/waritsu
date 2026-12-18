'use client';

// Issue #94（PO 指示）: 管理者（approver ロール）向けの Strata エンドポイント設定パネル。
// 秘密値はサーバーから ever 取得しないため、入力欄は空欄＝変更なし、入力時のみ送信する。
import { LoaderCircle, ShieldCheck, Timer, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

type SettingsStatus = {
  fields: Record<string, { configured: boolean; source: 'database' | 'environment' | 'unset' }>;
  timeoutMs: number | null;
  model: string | null;
  baseUrl: string | null;
  apiKeySecretRef: string | null;
  accessClientSecretRef: string | null;
  secretBackend: 'db' | 'azure-keyvault';
  accessClientConfigured: boolean;
  accessClientPartial: boolean;
};

const sourceLabels: Record<string, string> = {
  database: 'DB（管理画面）',
  environment: '環境変数',
  unset: '未設定',
};

export function AdminSettingsPanel() {
  const [status, setStatus] = useState<SettingsStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [timeoutMs, setTimeoutMs] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [apiKeySecretRef, setApiKeySecretRef] = useState('');
  const [accessClientId, setAccessClientId] = useState('');
  const [accessClientSecret, setAccessClientSecret] = useState('');
  const [accessClientSecretRef, setAccessClientSecretRef] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/v1/admin/settings/strata', { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? '設定を読み込めません');
      setStatus(body.settings as SettingsStatus);
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '接続できません');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function request(method: 'PUT' | 'DELETE', payload?: object) {
    setBusy(true);
    try {
      const response = await fetch('/api/v1/admin/settings/strata', {
        method,
        headers: payload ? { 'Content-Type': 'application/json' } : undefined,
        body: payload ? JSON.stringify(payload) : undefined,
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? '操作を受け付けられません');
      if (payload) {
        setStatus(body.settings as SettingsStatus);
        setBaseUrl(''); setModel(''); setTimeoutMs(''); setApiKey(''); setApiKeySecretRef('');
        setAccessClientId(''); setAccessClientSecret(''); setAccessClientSecretRef('');
        setMessage('設定を保存しました。Strata ランタイムの driver には再起動後に反映されます。');
      } else {
        setBaseUrl(''); setModel(''); setTimeoutMs(''); setApiKey(''); setApiKeySecretRef('');
        setAccessClientId(''); setAccessClientSecret(''); setAccessClientSecretRef('');
        setMessage('DB 保存設定をすべて削除しました。driver 起動時は環境変数が使われます。');
        await load();
      }
      setError('');
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作に失敗しました');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    // 空欄＝変更なし、空文字送信は禁止（サーバー側スキーマも same）。秘密値は入力時のみ送信。
    const timeout = timeoutMs.trim();
    if (timeout !== '' && (!/^\d+$/.test(timeout) || Number(timeout) <= 0 || Number(timeout) > 600_000)) {
      setError('タイムアウトは 1〜600000 の整数で指定してください。');
      return;
    }
    // Issue #159(a): Access のシークレットは db モードでは平文、azure-keyvault モードでは
    // シークレット名（参照）を使う。クライアント ID はどちらでも必須（両方または両なし）。
    const accessId = accessClientId.trim();
    const accessSecret = accessClientSecret.trim();
    const accessRef = accessClientSecretRef.trim();
    if ((accessId !== '') !== (accessSecret !== '' || accessRef !== '')) {
      setError('Cloudflare Access のクライアント ID は、シークレット（db モード）またはシークレット名（Key Vault モード）と両方入力してください。');
      return;
    }
    if (accessSecret !== '' && accessRef !== '') {
      setError('Cloudflare Access のシークレットとシークレット名は同時に入力できません。');
      return;
    }
    const patch: Record<string, unknown> = {};
    if (baseUrl.trim()) patch.baseUrl = baseUrl.trim();
    if (model.trim()) patch.model = model.trim();
    if (timeout !== '') patch.timeoutMs = Number(timeout);
    if (apiKey.trim()) patch.apiKey = apiKey.trim();
    if (apiKeySecretRef.trim()) patch.apiKeySecretRef = apiKeySecretRef.trim();
    if (accessId !== '' && accessSecret !== '') {
      patch.accessClientId = accessId;
      patch.accessClientSecret = accessSecret;
    }
    if (accessRef !== '') {
      patch.accessClientId = accessId;
      patch.accessClientSecretRef = accessRef;
    }
    if (!Object.keys(patch).length) {
      setMessage('変更のある項目がありません。');
      return;
    }
    await request('PUT', patch);
  }

  if (loading && !status) {
    return <div className="loading-state" role="status"><LoaderCircle size={19} className="spin" /> 設定を読み込んでいます…</div>;
  }

  const fieldState = (name: string) => {
    const info = status?.fields[name];
    if (!info) return '';
    return info.configured
      ? `設定済み · 取得元: ${sourceLabels[info.source]}`
      : '未設定（環境変数も未設定）';
  };

  return (
    <section className="section" aria-labelledby="admin-settings-heading">
      <div className="section-heading">
        <div>
          <h2 className="section-title" id="admin-settings-heading"><ShieldCheck size={15} color="#176f5b" /> Strata エンドポイント設定</h2>
          <p className="section-subtitle">
            Issue #94。DB に保存した設定は Strata ランタイム driver 起動時に環境変数を上書きします。
            秘密値は画面に表示・保存されません（送信後の再表示は不可）。
            シークレットの保管先は環境変数 AGENTSTACK_SECRET_BACKEND で選択します（db=DB 平文・ローカル開発向け / azure-keyvault=秘密値は Key Vault 管理、DB にはシークレット名のみ保存）。
          </p>
        </div>
      </div>
      {error && <div className="error-banner" role="alert">{error}</div>}
      {message && <div className="empty-state" role="status">{message}</div>}
      {status?.accessClientPartial && (
        <div className="error-banner" role="alert">Cloudflare Access のクライアント ID / シークレットが片方のみ設定されています。driver 起動時に拒否されます。</div>
      )}
      <div className="panel-body" style={{ display: 'grid', gap: 12 }}>
        <div>
          <label className="field-label" htmlFor="admin-base-url">Strata Base URL（現在: {fieldState('baseUrl')}）</label>
          <input id="admin-base-url" className="textarea" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder={status?.baseUrl ?? 'https://…（変更する場合のみ入力）'} />
        </div>
        <div>
          <label className="field-label" htmlFor="admin-model">モデル（現在: {fieldState('model')}）</label>
          <input id="admin-model" className="textarea" value={model} onChange={(event) => setModel(event.target.value)} placeholder={status?.model ?? 'モデル名（変更する場合のみ入力）'} />
        </div>
        <div>
          <label className="field-label" htmlFor="admin-timeout">タイムアウト ms（現在: {fieldState('timeoutMs')}{status?.timeoutMs !== null ? ` · 実効値 ${status?.timeoutMs}` : ''}）</label>
          <input id="admin-timeout" className="textarea" value={timeoutMs} onChange={(event) => setTimeoutMs(event.target.value)} placeholder="1〜600000 の整数（実効アテンプト期限に応じ上限が制限されます。変更する場合のみ入力）" inputMode="numeric" />
        </div>
        <div>
          <label className="field-label" htmlFor="admin-api-key">API キー（現在: {fieldState('apiKey')}{status?.secretBackend === 'azure-keyvault' ? ' · azure-keyvault バックエンドでは保存不可' : ''}）</label>
          <input id="admin-api-key" type="password" className="textarea" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={status?.fields.apiKey?.configured ? '設定済み（変更する場合のみ入力）' : 'API キーを入力'} autoComplete="off" />
        </div>
        <div>
          <label className="field-label" htmlFor="admin-api-key-secret-ref">API キー シークレット名（Key Vault・現在: {fieldState('apiKeySecretRef')}{status?.apiKeySecretRef ? ` · ${status.apiKeySecretRef}` : ''}）</label>
          <input id="admin-api-key-secret-ref" className="textarea" value={apiKeySecretRef} onChange={(event) => setApiKeySecretRef(event.target.value)} placeholder={status?.fields.apiKeySecretRef?.configured ? '設定済み（変更する場合のみ入力）' : 'Key Vault のシークレット名（例: strata-api-key）'} autoComplete="off" />
          <p className="section-subtitle" style={{ margin: '4px 0 0' }}>
            AGENTSTACK_SECRET_BACKEND=azure-keyvault の場合、driver 起動時にこのシークレット名で Key Vault から API キーを取得します（シークレット名は英数字とハイフンのみ・英字または数字で始まり最大 127 文字）。秘密値本体は DB に保存されません。
          </p>
        </div>
        <div>
          <label className="field-label" htmlFor="admin-access-client-id">Cloudflare Access クライアント ID（現在: {fieldState('accessClientId')}）</label>
          <input id="admin-access-client-id" className="textarea" value={accessClientId} onChange={(event) => setAccessClientId(event.target.value)} placeholder={status?.fields.accessClientId?.configured ? '設定済み（変更する場合・両方同時に入力）' : 'クライアント ID（シークレットと両方入力）'} autoComplete="off" />
        </div>
        <div>
          <label className="field-label" htmlFor="admin-access-client-secret">Cloudflare Access クライアント シークレット（現在: {fieldState('accessClientSecret')}{status?.secretBackend === 'azure-keyvault' ? ' · azure-keyvault バックエンドでは保存不可' : ''}）</label>
          <input id="admin-access-client-secret" type="password" className="textarea" value={accessClientSecret} onChange={(event) => setAccessClientSecret(event.target.value)} placeholder={status?.fields.accessClientSecret?.configured ? '設定済み（変更する場合・クライアント ID と両方入力）' : 'シークレット（クライアント ID と両方入力）'} autoComplete="off" />
        </div>
        <div>
          <label className="field-label" htmlFor="admin-access-client-secret-ref">Access シークレット名（Key Vault・現在: {fieldState('accessClientSecretRef')}{status?.accessClientSecretRef ? ` · ${status.accessClientSecretRef}` : ''}）</label>
          <input id="admin-access-client-secret-ref" className="textarea" value={accessClientSecretRef} onChange={(event) => setAccessClientSecretRef(event.target.value)} placeholder={status?.fields.accessClientSecretRef?.configured ? '設定済み（変更する場合のみ入力）' : 'Key Vault のシークレット名（例: strata-access-client-secret）'} autoComplete="off" />
          <p className="section-subtitle" style={{ margin: '4px 0 0' }}>
            AGENTSTACK_SECRET_BACKEND=azure-keyvault の場合、driver 起動時にこのシークレット名で Key Vault から Access クライアント シークレットを取得します（秘密値本体は DB に保存されません）。
          </p>
        </div>
        <div className="manual-actions">
          <button className="button" disabled={busy} onClick={() => void save()}>保存</button>
          <button className="button" disabled={busy} onClick={() => void request('DELETE')} title="DB 保存設定をすべて削除し、環境変数設定に戻します">DB 設定をリセット</button>
        </div>
      </div>
    </section>
  );
}

// Issue #69（P13 PO 承認 2026-11-30）: クラウド LLM 月次予算パネル。
// 予算上限（既定 100,000 円/ワークスペース、UTC 暦月）を閲覧・変更する。
type BudgetStatus = {
  limitJpy: number;
  source: 'database' | 'default';
  maxJpy: number;
  defaultJpy: number;
};

export function AdminBudgetPanel() {
  const [status, setStatus] = useState<BudgetStatus | null>(null);
  const [usedJpy, setUsedJpy] = useState(0);
  const [recordCount, setRecordCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [limitInput, setLimitInput] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/v1/admin/settings/budget', { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? '設定を読み込めません');
      setStatus(body.settings as BudgetStatus);
      setUsedJpy(Number(body.usage?.usedJpy ?? 0));
      setRecordCount(Number(body.usage?.recordCount ?? 0));
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '接続できません');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function save() {
    const value = limitInput.trim();
    if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > (status?.maxJpy ?? 100_000_000)) {
      setError(`予算は 1〜${(status?.maxJpy ?? 100_000_000).toLocaleString('ja-JP')} の整数で指定してください。`);
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/v1/admin/settings/budget', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cloudMonthlyLimitJpy: Number(value) }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? '操作を受け付けられません');
      setStatus(body.settings as BudgetStatus);
      setLimitInput('');
      setMessage('クラウド月次予算を保存しました。worker ループは次の周期から新しい上限を強制します。');
      setError('');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作に失敗しました');
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setBusy(true);
    try {
      const response = await fetch('/api/v1/admin/settings/budget', { method: 'DELETE' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? '操作を受け付けられません');
      setLimitInput('');
      setMessage('DB 保存設定を削除し、既定値に戻しました。');
      setError('');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作に失敗しました');
    } finally {
      setBusy(false);
    }
  }

  if (loading && !status) {
    return <div className="loading-state" role="status"><LoaderCircle size={19} className="spin" /> 設定を読み込んでいます…</div>;
  }

  return (
    <section className="section" aria-labelledby="admin-budget-heading">
      <div className="section-heading">
        <div>
          <h2 className="section-title" id="admin-budget-heading"><Wallet size={15} color="#176f5b" /> クラウド LLM 月次予算</h2>
          <p className="section-subtitle">
            Issue #69。集計窓は UTC 暦月。当月の cost 計測記録がない間は「予算内」とは扱いません（HR14-05）。
            オンプレ LLM には費用上限はありません。費用計測源（プロバイダ単価）接続後の記録が台帳に反映されます。
          </p>
        </div>
      </div>
      {error && <div className="error-banner" role="alert">{error}</div>}
      {message && <div className="empty-state" role="status">{message}</div>}
      <div className="panel-body" style={{ display: 'grid', gap: 12 }}>
        <p style={{ margin: 0 }}>
          現在の上限: <strong>{status?.limitJpy.toLocaleString('ja-JP')} 円</strong>
          （取得元: {status?.source === 'database' ? 'DB（管理画面）' : `既定値 ${status?.defaultJpy.toLocaleString('ja-JP')} 円`}）
          ・当月記録済みの利用額: <strong>{usedJpy.toLocaleString('ja-JP')} 円</strong>
          ・当月 cost 計測記録: <strong>{recordCount.toLocaleString('ja-JP')} 件</strong>
        </p>
        <div>
          <label className="field-label" htmlFor="admin-budget-limit">新しい月次予算（円）</label>
          <input id="admin-budget-limit" className="textarea" value={limitInput} onChange={(event) => setLimitInput(event.target.value)} placeholder={`1〜${(status?.maxJpy ?? 100_000_000).toLocaleString('ja-JP')} の整数（変更する場合のみ入力）`} inputMode="numeric" />
        </div>
        <div className="manual-actions">
          <button className="button" disabled={busy} onClick={() => void save()}>予算を保存</button>
          <button className="button" disabled={busy} onClick={() => void reset()} title="DB 保存設定を削除し、既定値に戻します">既定値に戻す</button>
        </div>
      </div>
    </section>
  );
}

// Issue #116: 承認 TTL パネル。
// ワークスペース単位のオーバーライド（#81 承認値: 既定 240 分）。未設定時は
// ピン中エージェント定義版の approval_ttl_minutes が使われる。
type ApprovalTtlStatus = {
  minutes: number;
  source: 'database' | 'default';
  minMinutes: number;
  maxMinutes: number;
  defaultMinutes: number;
};

export function AdminTtlPanel() {
  const [status, setStatus] = useState<ApprovalTtlStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [ttlInput, setTtlInput] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/v1/admin/settings/ttl', { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? '設定を読み込めません');
      setStatus(body.settings as ApprovalTtlStatus);
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '接続できません');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function save() {
    // 厳格検証はサーバー側スキーマ（整数 1〜1440）と同じ基準でクライアントでも行う。
    const value = ttlInput.trim();
    if (!/^\d+$/.test(value) || Number(value) < (status?.minMinutes ?? 1) || Number(value) > (status?.maxMinutes ?? 1440)) {
      setError(`承認 TTL は ${(status?.minMinutes ?? 1)}〜${(status?.maxMinutes ?? 1440)} 分の整数で指定してください。`);
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/v1/admin/settings/ttl', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approvalTtlMinutes: Number(value) }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? '操作を受け付けられません');
      setStatus(body.settings as ApprovalTtlStatus);
      setTtlInput('');
      setMessage('承認 TTL を保存しました。今後の提案・判定から新しい TTL が使われます（発行済みの失効時刻は変わりません）。');
      setError('');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作に失敗しました');
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setBusy(true);
    try {
      const response = await fetch('/api/v1/admin/settings/ttl', { method: 'DELETE' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? '操作を受け付けられません');
      setTtlInput('');
      setMessage('DB 保存のオーバーライドを削除し、定義版 TTL / 既定値に戻しました。');
      setError('');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作に失敗しました');
    } finally {
      setBusy(false);
    }
  }

  if (loading && !status) {
    return <div className="loading-state" role="status"><LoaderCircle size={19} className="spin" /> 設定を読み込んでいます…</div>;
  }

  return (
    <section className="section" aria-labelledby="admin-ttl-heading">
      <div className="section-heading">
        <div>
          <h2 className="section-title" id="admin-ttl-heading"><Timer size={15} color="#176f5b" /> 承認 TTL</h2>
          <p className="section-subtitle">
            Issue #116。Tool 実行承認の失効期限のワークスペース単位のオーバーライドです（#81: 既定 {status?.defaultMinutes ?? 240} 分）。
            オーバーライド未設定のあいだはピン中エージェント定義版の TTL が使われます。
          </p>
        </div>
      </div>
      {error && <div className="error-banner" role="alert">{error}</div>}
      {message && <div className="empty-state" role="status">{message}</div>}
      <div className="panel-body" style={{ display: 'grid', gap: 12 }}>
        <p style={{ margin: 0 }}>
          現在の TTL: <strong>{status?.minutes.toLocaleString('ja-JP')} 分</strong>
          （取得元: {status?.source === 'database' ? 'DB（管理画面）' : `既定値 ${status?.defaultMinutes} 分（オーバーライドなし・定義版 TTL に従う）`}）
        </p>
        <div>
          <label className="field-label" htmlFor="admin-ttl-minutes">新しい承認 TTL（分）</label>
          <input id="admin-ttl-minutes" className="textarea" value={ttlInput} onChange={(event) => setTtlInput(event.target.value)} placeholder={`${status?.minMinutes ?? 1}〜${status?.maxMinutes ?? 1440} の整数（変更する場合のみ入力）`} inputMode="numeric" />
        </div>
        <div className="manual-actions">
          <button className="button" disabled={busy} onClick={() => void save()}>TTL を保存</button>
          <button className="button" disabled={busy} onClick={() => void reset()} title="DB 保存のオーバーライドを削除し、定義版 TTL / 既定値に戻します">既定値に戻す</button>
        </div>
      </div>
    </section>
  );
}
