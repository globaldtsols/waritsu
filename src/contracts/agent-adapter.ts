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
  mock: {
    start: 'supported', answer: 'supported', approval_decision: 'supported', complete: 'supported',
    tool_call: 'supported', reconcile: 'supported', child_agents: 'unsupported', usage: 'unsupported',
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
