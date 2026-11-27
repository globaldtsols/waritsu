import { cookies } from 'next/headers';
import { AuthGate } from '@/components/auth-gate';
import { Dashboard } from '@/components/dashboard';
import { actorFromSessionCookieValue, mockAuthEnabled, SESSION_COOKIE_NAME } from '@/server/auth';

export default async function Home() {
  const store = await cookies();
  const actor =
    actorFromSessionCookieValue(store.get(SESSION_COOKIE_NAME)?.value) ??
    (mockAuthEnabled() ? { id: 'local-developer', role: 'approver' as const } : null);

  return (
    <AuthGate initialActor={actor}>
      <Dashboard />
    </AuthGate>
  );
}
