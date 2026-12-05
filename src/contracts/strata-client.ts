// PH10（#40）: オンプレ Strata（OpenAI 互換・ホスト型接続）向け最小クライアント。
// API キーはログに出さない。失敗時は観測を捏造せず例外を投げ、呼び出し側が outcome_unknown として扱う。

export type StrataConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  // Cloudflare Access サービス トークン（Issue #40 決定①）。任意。
  // 設定する場合は両方必須（片方のみは fail-closed で拒否）。
  accessClientId?: string;
  accessClientSecret?: string;
};

export type StrataMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type StrataToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };

export type StrataToolSpec = {
  type: 'function';
  function: { name: string; description?: string; parameters: Record<string, unknown> };
};

export type StrataChatResult = {
  content: string | null;
  toolCalls?: StrataToolCall[];
  finishReason?: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
};

export type StrataChatOptions = {
  tools?: StrataToolSpec[];
  toolChoice?: 'auto' | 'required';
  signal?: AbortSignal;
  timeoutMs?: number;
};

function endpoint(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}

function withTimeout(signal: AbortSignal | undefined, timeoutMs: number | undefined): AbortSignal | undefined {
  const timeout = timeoutMs != null ? AbortSignal.timeout(timeoutMs) : undefined;
  if (!signal) return timeout;
  if (!timeout) return signal;
  return AbortSignal.any([signal, timeout]);
}

// サービス トークンの値は例外メッセージにも含めない（fail-closed）。
function accessHeaders(config: StrataConfig): Record<string, string> {
  const id = config.accessClientId?.trim() ?? '';
  const secret = config.accessClientSecret?.trim() ?? '';
  if (!id && !secret) return {};
  if (!id || !secret) {
    throw new Error('CF-Access service token requires both AGENTSTACK_STRATA_ACCESS_CLIENT_ID and AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET');
  }
  return { 'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': secret };
}

async function request(config: StrataConfig, path: string, body: Record<string, unknown> | undefined, options: StrataChatOptions = {}): Promise<Response> {
  const signal = withTimeout(options.signal, options.timeoutMs);
  const response = await fetch(endpoint(config.baseUrl, path), {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
      ...accessHeaders(config),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  if (!response.ok) {
    // レスポンス本文にキー等の機密が混ざりうるため status のみ出す。
    throw new Error(`Strata request failed: ${path} HTTP ${response.status}`);
  }
  return response;
}

export async function strataChat(config: StrataConfig, messages: StrataMessage[], options: StrataChatOptions = {}): Promise<StrataChatResult> {
  const body: Record<string, unknown> = { model: config.model, messages, stream: false };
  if (options.tools) {
    body.tools = options.tools;
    if (options.toolChoice) body.tool_choice = options.toolChoice;
  }
  const response = await request(config, '/chat/completions', body, options);
  const json: any = await response.json();
  const choice = json?.choices?.[0];
  const toolCalls = choice?.message?.tool_calls;
  return {
    content: choice?.message?.content ?? null,
    toolCalls: Array.isArray(toolCalls) && toolCalls.length > 0 ? toolCalls : undefined,
    finishReason: choice?.finish_reason,
    usage: json?.usage ?? undefined,
  };
}

export async function strataModels(config: StrataConfig, options: StrataChatOptions = {}): Promise<string[]> {
  const response = await request(config, '/models', undefined, options);
  const json: any = await response.json();
  return (json?.data ?? []).map((m: any) => String(m?.id ?? ''));
}
