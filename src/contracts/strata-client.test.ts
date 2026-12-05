// Issue #40 決定①: Cloudflare Access サービス トークン ヘッダーの単体テスト。
// - 未設定時は CF-Access-* ヘッダーを送らない（従来動作）
// - 両方設定時はヘッダーを送る
// - 片方のみはリクエスト前に fail-closed で拒否し、シークレットを例外へ出さない
import { afterEach, beforeAll, afterAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { strataChat, type StrataConfig } from './strata-client';

let server: Server;
let baseUrl: string;
let lastHeaders: Record<string, string | string[] | undefined> | null = null;
let requestCount = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    requestCount += 1;
    lastHeaders = req.headers as Record<string, string | string[] | undefined>;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: 'PONG' }, finish_reason: 'stop' }] }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}/v1`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

// baseUrl は beforeAll で確定するため、config は呼び出し時に組み立てる。
const baseConfig = (): StrataConfig => ({ baseUrl, apiKey: 'test-api-key', model: 'test-model' });
const chat = () => strataChat(baseConfig(), [{ role: 'user', content: 'ping' }], { timeoutMs: 5000 });

describe('CF-Access service token headers (Issue #40)', () => {
  it('sends no CF-Access headers when not configured', async () => {
    lastHeaders = null;
    await chat();
    expect(lastHeaders!['cf-access-client-id']).toBeUndefined();
    expect(lastHeaders!['cf-access-client-secret']).toBeUndefined();
    expect(lastHeaders!['authorization']).toBe('Bearer test-api-key');
  });

  it('sends both service token headers when both configured', async () => {
    lastHeaders = null;
    const config = { ...baseConfig(), accessClientId: 'client-id-value', accessClientSecret: 'client-secret-value' };
    const result = await strataChat(config, [{ role: 'user', content: 'ping' }], { timeoutMs: 5000 });
    expect(result.content).toBe('PONG');
    expect(lastHeaders!['cf-access-client-id']).toBe('client-id-value');
    expect(lastHeaders!['cf-access-client-secret']).toBe('client-secret-value');
  });

  it('fails closed when only client id is set (no request sent, secret not leaked)', async () => {
    const before = requestCount;
    const config = { ...baseConfig(), accessClientId: 'client-id-only' };
    await expect(strataChat(config, [{ role: 'user', content: 'ping' }], { timeoutMs: 5000 }))
      .rejects.toThrow(/requires both AGENTSTACK_STRATA_ACCESS_CLIENT_ID and AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET/);
    expect(requestCount).toBe(before);
  });

  it('fails closed when only client secret is set (no request sent, secret not leaked)', async () => {
    const before = requestCount;
    const config = { ...baseConfig(), accessClientSecret: 'secret-only-value' };
    const error = await strataChat(config, [{ role: 'user', content: 'ping' }], { timeoutMs: 5000 }).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain('secret-only-value');
    expect(requestCount).toBe(before);
  });

  it('treats whitespace-only values as not configured', async () => {
    lastHeaders = null;
    const config = { ...baseConfig(), accessClientId: '   ', accessClientSecret: '  ' };
    await strataChat(config, [{ role: 'user', content: 'ping' }], { timeoutMs: 5000 });
    expect(lastHeaders!['cf-access-client-id']).toBeUndefined();
    expect(lastHeaders!['cf-access-client-secret']).toBeUndefined();
  });
});
