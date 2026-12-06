'use client';

import { LogOut, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LoginForm } from './login-form';

type Actor = { id: string; role: string };

export function AuthGate({ initialActor, children }: { initialActor: Actor | null; children: React.ReactNode }) {
  const [actor, setActor] = useState<Actor | null>(initialActor);

  // #85（PO 決定③）: 期限切れ・失効の自動ログアウト。60 秒ごとにセッションを再確認し、
  // 明示的な 401 のときだけログイン画面へ戻す。ネットワークエラーでは判定しない
  // （一時的な障害での誤ログアウトを防ぐ。再試行は次の poll が担当する）。
  useEffect(() => {
    if (!actor) return;
    const timer = setInterval(() => {
      void fetch('/api/v1/auth/session', { cache: 'no-store' })
        .then((response) => {
          if (response.status === 401) setActor(null);
        })
        .catch(() => null);
    }, 60_000);
    return () => clearInterval(timer);
  }, [actor]);

  async function signOut() {
    await fetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => null);
    setActor(null);
  }

  if (!actor) return <LoginForm onAuthenticated={setActor} />;

  return (
    <>
      <div className="session-bar">
        <span className="actor-pill">
          <ShieldCheck size={13} /> {actor.id} · {actor.role}
        </span>
        <button className="button" type="button" onClick={() => void signOut()}>
          <LogOut size={13} /> ログアウト
        </button>
      </div>
      {children}
    </>
  );
}
