'use client';

import { AlertCircle, LockKeyhole } from 'lucide-react';
import { useState } from 'react';

type Actor = { id: string; role: string };

export function LoginForm({ onAuthenticated }: { onAuthenticated: (actor: Actor) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, totpCode }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        setError(typeof body?.error === 'string' ? body.error : 'ログインできませんでした。');
        return;
      }
      onAuthenticated(body.actor as Actor);
    } catch {
      setError('ネットワークエラーでログインできませんでした。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={submit}>
        <p className="eyebrow">和律</p>
        <h1>AI Control Room ログイン</h1>
        <p className="login-note">
          IdP（Entra ID / SAML）連携までは、管理者アカウントでのみログインできます。
        </p>
        <label className="field-label" htmlFor="login-username">ユーザー名</label>
        <input
          id="login-username"
          className="login-input"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoComplete="username"
          autoFocus
          required
        />
        <label className="field-label" htmlFor="login-password">パスワード</label>
        <input
          id="login-password"
          className="login-input"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          required
        />
        {/* #85（PO 決定④: MFA 必須）: TOTP 6 桁コード。認証アプリの登録名は TOTP issuer「Waritsu」（#137: 旧名「AgentStack」から統一）。 */}
        <label className="field-label" htmlFor="login-totp">MFA コード（6 桁）</label>
        <input
          id="login-totp"
          className="login-input"
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          value={totpCode}
          onChange={(event) => setTotpCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
          autoComplete="one-time-code"
          required
        />
        {error && (
          <p className="login-error" role="alert">
            <AlertCircle size={13} /> {error}
          </p>
        )}
        <button className="button primary login-submit" type="submit" disabled={busy}>
          <LockKeyhole size={13} /> {busy ? 'ログイン中…' : 'ログイン'}
        </button>
      </form>
    </main>
  );
}
