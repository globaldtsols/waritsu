import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, errorResponse } from './api';
import { AuthenticationError } from './auth';

// #14/#16: 例外→HTTP マッピングの単一出入口 errorResponse の契約テスト。
// PostgreSQL 由来エラー（sqlstate を持つ）の分類と、DB エラーのサーバーログ記録を検証する。

async function bodyOf(response: Response) {
  return (await response.json()) as { error: string };
}

describe('errorResponse', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('ApiError は自分で選んだステータスをそのまま返す', async () => {
    const response = errorResponse(new ApiError(422, 'Invalid request body'), 'Failed to load');
    expect(response.status).toBe(422);
    expect(await bodyOf(response)).toEqual({ error: 'Invalid request body' });
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('AuthenticationError は 401 を返す', async () => {
    const response = errorResponse(new AuthenticationError('Local mock authentication is disabled'), 'Failed to load');
    expect(response.status).toBe(401);
    expect(await bodyOf(response)).toEqual({ error: 'Local mock authentication is disabled' });
  });

  it('idempotency 台帳の unique_violation (23505) は 409 のまま', async () => {
    const error = Object.assign(new Error('duplicate key value violates unique constraint "commands_actor_id_idempotency_key_key"'), {
      code: '23505',
      constraint: 'commands_actor_id_idempotency_key_key',
    });
    const response = errorResponse(error, 'Failed to load');
    expect(response.status).toBe(409);
    expect(await bodyOf(response)).toEqual({ error: 'Conflicting concurrent request' });
    // サーバーログには sqlstate と制約名を残す（#16）。
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0]?.[1]).toMatchObject({
      sqlstate: '23505',
      constraint: 'commands_actor_id_idempotency_key_key',
    });
  });

  it('idempotency と無関係な制約違反を 409 に誤分類しない（503 扱い）', async () => {
    const error = Object.assign(new Error('duplicate key value violates unique constraint "sessions_pkey"'), {
      code: '23505',
      constraint: 'sessions_pkey',
    });
    const response = errorResponse(error, 'Failed to load');
    expect(response.status).toBe(503);
    expect(await bodyOf(response)).toEqual({ error: 'Failed to load' });
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0]?.[1]).toMatchObject({ sqlstate: '23505', constraint: 'sessions_pkey' });
  });

  it('他の PostgreSQL エラーもログしてから 503', async () => {
    const error = Object.assign(new Error('deadlock detected'), { code: '40P01' });
    const response = errorResponse(error, 'Failed to save');
    expect(response.status).toBe(503);
    expect(await bodyOf(response)).toEqual({ error: 'Failed to save' });
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0]?.[1]).toMatchObject({ sqlstate: '40P01' });
  });

  it('想定外エラーは fallback で 503（ログには sqlstate なしで落ちない）', async () => {
    const response = errorResponse(new Error('connection timeout'), 'Failed to load dashboard');
    expect(response.status).toBe(503);
    expect(await bodyOf(response)).toEqual({ error: 'Failed to load dashboard' });
    expect(consoleError).not.toHaveBeenCalled();
  });
});
