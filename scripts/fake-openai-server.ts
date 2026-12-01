// Issue #40（PH10/M3）drill 専用: OpenAI 互換の偽 Strata サーバー。
// ⚠️ はしご訓練専用で G3 実証の証拠ではない。127.0.0.1 のみにしか bind しない
// （本番ホストやオンプレ環境へ誤って接続先を成り替わせる事故を防ぐ）。
// scripts/strata-runtime-check.ts が同一プロセス内で起動し、スクリプト済みの
// 応答（Tool 提案 / テキスト / HTTP エラー / ハング）を返す。
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export type FakeUsage = { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };

export type FakeScript =
  | { kind: 'tool'; calls: Array<{ name: string; arguments: Record<string, unknown> }>; usage?: FakeUsage }
  // finishReason: 既定 'stop'。null で finish_reason キー自体を欠落させる（drill S8・CTO 指摘 #3）。
  | { kind: 'text'; content: string; usage?: FakeUsage; finishReason?: string | null }
  | { kind: 'status'; status: number }
  | { kind: 'hang' };

export type FakeRequestLog = {
  path: string;
  toolChoice?: string;
  tools: string[];
  messageCount: number;
  messages: Array<{ role: string; content: string }>;
};

export type FakeStats = {
  chatRequests: number;
  modelsRequests: number;
  exhausted: number;
  requests: FakeRequestLog[];
};

export type FakeStrataServer = {
  baseUrl: string;
  reset: (script: FakeScript[]) => void;
  stats: () => FakeStats;
  close: () => Promise<void>;
};

const DEFAULT_USAGE: FakeUsage = { prompt_tokens: 100, completion_tokens: 20 };

function usageOf(script: { usage?: FakeUsage }): FakeUsage {
  const u = script.usage ?? DEFAULT_USAGE;
  return { ...u, total_tokens: u.total_tokens ?? (u.prompt_tokens ?? 0) + (u.completion_tokens ?? 0) };
}

export async function startFakeStrataServer(apiKey = 'fake-key-do-not-use-in-production'): Promise<FakeStrataServer> {
  let queue: FakeScript[] = [];
  let chatRequests = 0;
  let modelsRequests = 0;
  let exhausted = 0;
  const requests: FakeRequestLog[] = [];

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const bodyRaw = Buffer.concat(chunks).toString('utf8');
      const url = (request.url ?? '').split('?')[0];
      const auth = request.headers.authorization ?? '';

      if (url === '/__stats' && request.method === 'GET') {
        response.writeHead(200, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ chatRequests, modelsRequests, exhausted, requests }));
        return;
      }
      if (url === '/models' && request.method === 'GET') {
        if (!auth.startsWith('Bearer ')) { response.writeHead(401).end(); return; }
        modelsRequests += 1;
        response.writeHead(200, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ object: 'list', data: [{ id: 'strata-test', object: 'model' }] }));
        return;
      }
      if (url === '/chat/completions' && request.method === 'POST') {
        if (!auth.startsWith('Bearer ')) { response.writeHead(401).end(); return; }
        chatRequests += 1;
        let body: any = {};
        try { body = JSON.parse(bodyRaw); } catch { /* malformed → 400 below */ }
        if (body.messages == null) { response.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'invalid request' } })); return; }
        if (requests.length >= 10) requests.shift();
        requests.push({
          path: url,
          toolChoice: body.tool_choice,
          tools: Array.isArray(body.tools) ? body.tools.map((t: any) => String(t?.function?.name ?? '')) : [],
          messageCount: Array.isArray(body.messages) ? body.messages.length : 0,
          messages: (Array.isArray(body.messages) ? body.messages : []).map((m: any) => ({ role: String(m?.role ?? ''), content: String(m?.content ?? '') })),
        });
        const script = queue.shift();
        if (!script) {
          exhausted += 1;
          response.writeHead(400, { 'Content-Type': 'application/json' })
            .end(JSON.stringify({ error: { message: 'fake script exhausted' } }));
          return;
        }
        if (script.kind === 'hang') return; // 応答しない（client タイムアウト／強制終了 drill）
        if (script.kind === 'status') {
          response.writeHead(script.status, { 'Content-Type': 'application/json' })
            .end(JSON.stringify({ error: { message: `fake failure ${script.status}` } }));
          return;
        }
        if (script.kind === 'tool') {
          response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
            id: `fake-${chatRequests}`, object: 'chat.completion', model: body.model ?? 'strata-test',
            choices: [{ index: 0, message: { role: 'assistant', content: null,
              tool_calls: script.calls.map((c, i) => ({ id: `call_fake_${chatRequests}_${i}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.arguments) } })) },
              finish_reason: 'tool_calls' }],
            usage: usageOf(script),
          }));
          return;
        }
        const finishReason = script.finishReason === null
          ? undefined
          : script.finishReason ?? 'stop';
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          id: `fake-${chatRequests}`, object: 'chat.completion', model: body.model ?? 'strata-test',
          choices: [{ index: 0, message: { role: 'assistant', content: script.content }, ...(finishReason !== undefined ? { finish_reason: finishReason } : {}) }],
          usage: usageOf(script),
        }));
        return;
      }
      response.writeHead(404).end();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    reset: (script) => { queue = [...script]; },
    stats: () => ({ chatRequests, modelsRequests, exhausted, requests: [...requests] }),
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
}
