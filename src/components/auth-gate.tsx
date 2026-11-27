'use client';

import { LogOut, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { LoginForm } from './login-form';

type Actor = { id: string; role: string };

export function AuthGate({ initialActor, children }: { initialActor: Actor | null; children: React.ReactNode }) {
  const [actor, setActor] = useState<Actor | null>(initialActor);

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
