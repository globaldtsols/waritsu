export type LocalActor = {
  id: string;
  role: 'operator' | 'approver';
};

export class AuthenticationError extends Error {}

export function getLocalActor(): LocalActor {
  if (process.env.NODE_ENV === 'production' || process.env.MOCK_AUTH_ENABLED !== 'true') {
    throw new AuthenticationError('Local mock authentication is disabled');
  }

  return { id: 'local-developer', role: 'approver' };
}
