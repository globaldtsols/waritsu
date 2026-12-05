import assert from 'node:assert/strict';
import { Capability, CapabilityStatus, providerCapabilities } from '../src/contracts/agent-adapter';
import { strataChat, strataModels, StrataConfig } from '../src/contracts/strata-client';

// PH10（#40・PO 承認 2026-11-28）: オンプレ Strata（OpenAI 互換）実契約試験プローブ。
// 合否基準① 能力表 completeness、② 必須 PASS（function calling / usage token / abort 意味論）、
// ③ CI 組込み（未設定時は SKIPPED で exit 0）。計測できない能力は supported にしない（HR14-05）。
//
// 必要環境変数:
//   AGENTSTACK_STRATA_BASE_URL  公開 HTTPS エンドポイント（例: https://strata.example.com/v1）
//   AGENTSTACK_STRATA_API_KEY   API キー（ログ非表示）
//   AGENTSTACK_STRATA_MODEL     モデル名（省略時 'default'）
// 任意: AGENTSTACK_STRATA_TIMEOUT_MS（既定 30000）

type ProbeResult = { name: string; status: 'PASS' | 'FAIL' | 'SKIPPED'; note?: string };
const results: ProbeResult[] = [];
const record = (name: string, status: ProbeResult['status'], note?: string) => {
  results.push({ name, status, note });
  console.log(`  ${status.padEnd(7)} ${name}${note ? ` - ${note}` : ''}`);
};

const isAbortError = (error: unknown) =>
  error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError' || /abort|timeout/i.test(error.message));

async function main(): Promise<number> {
  console.log('Strata contract probe (on-prem, OpenAI-compatible, #40)');

  // ① 能力表 completeness: strata_onprem × 8 能力が欠けなく定義されていること（設定有無に依らず常時）
  const caps: Record<Capability, CapabilityStatus> | undefined = providerCapabilities.strata_onprem as
    Record<Capability, CapabilityStatus> | undefined;
  const all: Capability[] = ['start', 'answer', 'approval_decision', 'complete', 'tool_call', 'reconcile', 'child_agents', 'usage'];
  try {
    assert.ok(caps, 'providerCapabilities.strata_onprem missing');
    for (const c of all) assert.ok(caps[c], `strata_onprem.${c} undefined`);
    record('capability_table_completeness', 'PASS', 'strata_onprem x 8 capabilities defined');
  } catch (error) {
    record('capability_table_completeness', 'FAIL', (error as Error).message);
  }

  const baseUrl = process.env.AGENTSTACK_STRATA_BASE_URL;
  const apiKey = process.env.AGENTSTACK_STRATA_API_KEY;
  if (!baseUrl || !apiKey) {
    console.log('SKIPPED: AGENTSTACK_STRATA_BASE_URL / AGENTSTACK_STRATA_API_KEY 未設定（実環境接続は未実施）');
    const failed = results.filter((r) => r.status === 'FAIL').length;
    return failed > 0 ? 1 : 0;
  }
  // Issue #40 決定①: Cloudflare Access サービス トークン（両方設定時のみ送信・片方のみは FAIL）
  const accessClientId = (process.env.AGENTSTACK_STRATA_ACCESS_CLIENT_ID ?? '').trim();
  const accessClientSecret = (process.env.AGENTSTACK_STRATA_ACCESS_CLIENT_SECRET ?? '').trim();
  const config: StrataConfig = {
    baseUrl, apiKey, model: process.env.AGENTSTACK_STRATA_MODEL ?? 'default',
    accessClientId, accessClientSecret,
  };
  record('cf_access_service_token_config',
    (Boolean(accessClientId) === Boolean(accessClientSecret)) ? 'PASS' : 'FAIL',
    accessClientId && accessClientSecret ? 'service token configured (values hidden)' : 'not configured (direct origin)');
  const timeoutMs = Number(process.env.AGENTSTACK_STRATA_TIMEOUT_MS ?? 30000);
  console.log(`target=${baseUrl} model=${config.model} (key hidden)`);

  // 疎通 + 認証（HTTPS/キー妥当性）。キー不正は 401/403 として FAIL になる。
  try {
    const models = await strataModels(config, { timeoutMs });
    record('connectivity_auth', models.length > 0 ? 'PASS' : 'FAIL', models.length > 0 ? `${models.length} models listed` : 'empty model list');
  } catch (error) {
    record('connectivity_auth', 'FAIL', (error as Error).message);
  }

  // start: 基本 chat 完了
  try {
    const r = await strataChat(config, [{ role: 'user', content: 'Reply with exactly PONG.' }], { timeoutMs });
    record('start_basic_chat', r.content ? 'PASS' : 'FAIL', r.content ? `finish=${r.finishReason ?? 'n/a'}` : 'empty content');
  } catch (error) {
    record('start_basic_chat', 'FAIL', (error as Error).message);
  }

  // tool_call: function calling（②必須）
  const calcTool = {
    type: 'function' as const,
    function: {
      name: 'calculator',
      description: 'Evaluate an arithmetic expression',
      parameters: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'] },
    },
  };
  try {
    let r = await strataChat(config, [{ role: 'user', content: 'What is 2+2? Use the calculator tool.' }], {
      tools: [calcTool], toolChoice: 'required', timeoutMs,
    });
    if (!r.toolCalls) {
      // tool_choice:'required' 非対応プロバイダは auto で再試行（判定は tool_calls 観測のみ）
      r = await strataChat(config, [{ role: 'user', content: 'What is 2+2? You must call the calculator tool, do not answer directly.' }], {
        tools: [calcTool], toolChoice: 'auto', timeoutMs,
      });
    }
    const ok = r.toolCalls && r.toolCalls.length > 0 && !!r.toolCalls[0].function?.name;
    record('tool_call_function_calling', ok ? 'PASS' : 'FAIL', ok ? `tool=${r.toolCalls![0].function.name}` : 'no tool_calls observed');
  } catch (error) {
    record('tool_call_function_calling', 'FAIL', (error as Error).message);
  }

  // usage: token フィールド非ゼロ（②必須・HR14-05: 0 を計測値として偽らない）
  try {
    const r = await strataChat(config, [{ role: 'user', content: 'Say OK.' }], { timeoutMs });
    const total = r.usage?.total_tokens;
    const prompt = r.usage?.prompt_tokens ?? 0;
    const completion = r.usage?.completion_tokens ?? 0;
    const ok = r.usage != null && ((total != null && total > 0) || (prompt > 0 || completion > 0));
    record('usage_token_fields', ok ? 'PASS' : 'FAIL', r.usage ? `usage=${JSON.stringify(r.usage)}` : 'usage field absent');
  } catch (error) {
    record('usage_token_fields', 'FAIL', (error as Error).message);
  }

  // abort 意味論: クライアント側タイムアウトで要求が中断可能（台帳整合性は #40 リアル環境試験で確認）
  try {
    await strataChat(config, [{ role: 'user', content: 'Write a very long essay about everything.' }], { timeoutMs: 1 });
    record('abort_timeout_semantics', 'FAIL', 'request completed despite 1ms timeout');
  } catch (error) {
    record('abort_timeout_semantics', isAbortError(error) ? 'PASS' : 'FAIL', isAbortError(error) ? 'aborted as expected' : (error as Error).message);
  }

  // 単独では未検証のまま残す能力（実装接続後の対象シナリオで検証）
  record('reconcile_approval_complete_child_agents', 'SKIPPED', '実装接続後に対象シナリオで検証（現状 conditional/unverified のまま）');

  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\nSummary: PASS=${results.filter((r) => r.status === 'PASS').length} FAIL=${failed} SKIPPED=${results.filter((r) => r.status === 'SKIPPED').length}`);
  return failed > 0 ? 1 : 0;
}

main().then((code) => process.exit(code)).catch((error) => {
  console.error(`probe crashed: ${(error as Error).message}`);
  process.exit(1);
});
