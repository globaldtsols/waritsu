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
  github_copilot_sdk: unverified,
  devin: unverified,
  microsoft_foundry: unverified,
  microsoft_365_copilot: unverified,
  copilot_studio: unverified,
};

export function capabilityEnabled(provider: string, capability: Capability): boolean {
  return providerCapabilities[provider]?.[capability] === 'supported';
}
