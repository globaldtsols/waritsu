import { describe, expect, it } from 'vitest';
import { agentDefinitionSchema } from './workflow';

const base = {
  role: 'engineer' as const,
  instructions: 'test instructions',
  model: 'mock-model-v1',
  maxToolCalls: 5,
};

describe('agentDefinitionSchema workType (P13 Issue #68)', () => {
  it('defaults workType to code_development', () => {
    expect(agentDefinitionSchema.parse(base).workType).toBe('code_development');
  });

  it('accepts non_code_development', () => {
    expect(agentDefinitionSchema.parse({ ...base, workType: 'non_code_development' }).workType).toBe('non_code_development');
  });

  it('rejects unknown workType values', () => {
    expect(() => agentDefinitionSchema.parse({ ...base, workType: 'data_entry' })).toThrow();
  });

  it('still accepts the approved engineer tool-call limit of 5', () => {
    expect(agentDefinitionSchema.parse({ ...base, maxToolCalls: 5 }).maxToolCalls).toBe(5);
  });
});
