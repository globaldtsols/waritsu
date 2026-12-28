// 公開エンドポイントは API キー（Authorization: Bearer）のみで認証する（2026-12-27 撤去: Cloudflare Access サービス トークン）。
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

describe('API key only authentication (2026-12-27: Cloudflare Access removed)', () => {
  it('sends only the Authorization Bearer header (no CF-Access headers)', async () => {
    lastHeaders = null;
    await chat();
    expect(lastHeaders!['cf-access-client-id']).toBeUndefined();
    expect(lastHeaders!['cf-access-client-secret']).toBeUndefined();
    expect(lastHeaders!['authorization']).toBe('Bearer test-api-key');
  });
});
