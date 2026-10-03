import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthenticationError, getLocalActor } from './auth';

const originalMockAuth = process.env.MOCK_AUTH_ENABLED;

afterEach(() => {
  vi.unstubAllEnvs();
  if (originalMockAuth === undefined) delete process.env.MOCK_AUTH_ENABLED;
  else process.env.MOCK_AUTH_ENABLED = originalMockAuth;
});

describe('local mock authentication', () => {
  it('is refused in production even when the flag is enabled', () => {
    vi.stubEnv('NODE_ENV', 'production');
    process.env.MOCK_AUTH_ENABLED = 'true';
    expect(() => getLocalActor()).toThrow(AuthenticationError);
  });

  it('grants only the fixed local approver in development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    process.env.MOCK_AUTH_ENABLED = 'true';
    expect(getLocalActor()).toEqual({ id: 'local-developer', role: 'approver' });
  });
});
