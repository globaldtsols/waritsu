export type Capability = 'start' | 'answer' | 'approval_decision' | 'complete' | 'tool_call' | 'reconcile' | 'child_agents' | 'usage';
export type CapabilityStatus = 'supported' | 'conditional' | 'unverified' | 'unsupported';

export type AdapterCommand =
  | { type: 'start_task'; sessionId: string; taskId: string }
  | { type: 'answer_question' | 'permission_decision' | 'budget_decision'; sessionId: string; payload: Record<string, unknown> }
  | { type: 'complete_session'; sessionId: string };

export type AdapterObservation =
  | { outcome: 'delivered_observed'; sessionState: string; evidence: string }
  | { outcome: 'outcome_unknown'; reason: string }
  | { outcome: 'failed'; reason: string };

export interface AgentAdapter {
  readonly provider: string;
  readonly capabilities: Readonly<Record<Capability, CapabilityStatus>>;
}

const unverified: Record<Capability, CapabilityStatus> = {
  start: 'unverified', answer: 'unverified', approval_decision: 'unverified', complete: 'unverified',
  tool_call: 'unverified', reconcile: 'unverified', child_agents: 'unverified', usage: 'unverified',
};

export const providerCapabilities: Record<string, Record<Capability, CapabilityStatus>> = {
  // mock: 契約試験（scripts/contract-check.ts・npm run test:contract）で検証できた能力のみ supported。
  // PH9 で child_agents を契約フック（Adapter 申告）として mock レベル検証済み→supported（Issue #8・AT13）。
  // usage は token/cost 計測手段がなく未検証のまま（未取得を 0 で偽らない方針・HR14-05）。
  mock: {
    start: 'supported', answer: 'supported', approval_decision: 'supported', complete: 'supported',
    tool_call: 'supported', reconcile: 'supported', child_agents: 'supported', usage: 'unsupported',
  },
  genspark_manual: {
    start: 'unsupported', answer: 'unsupported', approval_decision: 'unsupported', complete: 'unsupported',
    tool_call: 'unsupported', reconcile: 'unsupported', child_agents: 'unsupported', usage: 'unsupported',
  },
  // strata_onprem: オンプレ Strata（OpenAI 互換・ホスト型接続、#40・PO 承認 2026-11-28）。
  // 初期値は承認済み能力表（未計測を supported/0 で偽らない・HR14-05）。
  // 2026-11-28 の実環境契約試験（scripts/strata-contract-check.ts）で start / tool_call / usage を
  // 実測 PASS → supported に更新。answer / approval_decision / complete / reconcile は AgentStack
  // ライフサイクル経由の未検証のため conditional、child_agents は unverified のまま（#40 後続試験）。
  strata_onprem: {
    start: 'supported', answer: 'conditional', approval_decision: 'conditional', complete: 'conditional',
    tool_call: 'supported', reconcile: 'conditional', child_agents: 'unverified', usage: 'supported',
  },
  github_copilot_sdk: unverified,
  devin: unverified,
  microsoft_foundry: unverified,
  microsoft_365_copilot: unverified,
  copilot_studio: unverified,
};

export function capabilityEnabled(provider: string, capability: Capability): boolean {
  return providerCapabilities[provider]?.[capability] === 'supported';
}
