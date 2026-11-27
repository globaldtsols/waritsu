import { describe, expect, it } from 'vitest';
import { capabilityEnabled, providerCapabilities, type Capability } from './agent-adapter';

const ALL_CAPABILITIES: Capability[] = ['start', 'answer', 'approval_decision', 'complete', 'tool_call', 'reconcile', 'child_agents', 'usage'];
const VALID_STATUSES = ['supported', 'conditional', 'unverified', 'unsupported'];

describe('capabilityEnabled', () => {
  it('enables only verified mock capabilities', () => {
    expect(capabilityEnabled('mock', 'start')).toBe(true);
    // PH9・AT13: 子エージェント検知は Adapter 契約フックとして mock レベルの契約試験で検証済み。
    expect(capabilityEnabled('mock', 'child_agents')).toBe(true);
    expect(capabilityEnabled('devin', 'start')).toBe(false);
    expect(capabilityEnabled('genspark_manual', 'start')).toBe(false);
    expect(capabilityEnabled('unknown_provider', 'start')).toBe(false);
  });
});

describe('provider capability table invariants（P02 能力表）', () => {
  it('declares every capability with a valid status for every provider', () => {
    for (const [provider, caps] of Object.entries(providerCapabilities)) {
      for (const capability of ALL_CAPABILITIES) {
        expect(caps[capability], `${provider}.${capability}`).toBeDefined();
        expect(VALID_STATUSES).toContain(caps[capability]);
      }
    }
  });

  it('supports capabilities only for the contract-tested mock provider', () => {
    for (const [provider, caps] of Object.entries(providerCapabilities)) {
      const supported = ALL_CAPABILITIES.filter((c) => caps[c] === 'supported');
      if (provider === 'mock') continue;
      expect(supported, `${provider} must stay gated until contract-verified`).toEqual([]);
    }
  });
});
