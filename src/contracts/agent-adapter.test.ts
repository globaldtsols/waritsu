import { describe, expect, it } from 'vitest';
import { capabilityEnabled } from './agent-adapter';

describe('capabilityEnabled', () => {
  it('enables only verified mock capabilities', () => {
    expect(capabilityEnabled('mock', 'start')).toBe(true);
    expect(capabilityEnabled('mock', 'child_agents')).toBe(false);
    expect(capabilityEnabled('devin', 'start')).toBe(false);
    expect(capabilityEnabled('genspark_manual', 'start')).toBe(false);
    expect(capabilityEnabled('unknown_provider', 'start')).toBe(false);
  });
});
