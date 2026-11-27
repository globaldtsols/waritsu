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
    // strata_onprem: 実測 PASS 済みは有効、未検証はゲート維持。
    expect(capabilityEnabled('strata_onprem', 'tool_call')).toBe(true);
    expect(capabilityEnabled('strata_onprem', 'answer')).toBe(false);
    expect(capabilityEnabled('strata_onprem', 'child_agents')).toBe(false);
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

  it('supports capabilities only for contract-verified providers', () => {
    // strata_onprem は 2026-11-28 実環境契約試験（test:contract:strata）で実測 PASS した
    // 3 能力のみ supported。それ以外の実測未了能力は必ずゲート維持（HR14-05）。
    const strataVerified: Capability[] = ['start', 'tool_call', 'usage'];
    for (const [provider, caps] of Object.entries(providerCapabilities)) {
      const supported = ALL_CAPABILITIES.filter((c) => caps[c] === 'supported');
      if (provider === 'mock') continue;
      if (provider === 'strata_onprem') {
        expect(supported.slice().sort()).toEqual([...strataVerified].sort());
        continue;
      }
      expect(supported, `${provider} must stay gated until contract-verified`).toEqual([]);
    }
  });
});
