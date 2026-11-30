import { describe, expect, it } from 'vitest';
import { agentDefinitionSchema } from './workflow';

const base = {
  role: 'engineer' as const,
  instructions: 'test instructions',
  model: 'mock-model-v1',
  maxToolCalls: 5,
};

describe('agentDefinitionSchema workType (P13 Issue #68)', () => {
  it('derives workType from role when unspecified (engineer only is code_development)', () => {
    expect(agentDefinitionSchema.parse(base).workType).toBe('code_development');
    expect(agentDefinitionSchema.parse({ ...base, role: 'pm' }).workType).toBe('non_code_development');
    expect(agentDefinitionSchema.parse({ ...base, role: 'reviewer' }).workType).toBe('non_code_development');
  });

  it('keeps an explicit workType regardless of role', () => {
    expect(agentDefinitionSchema.parse({ ...base, workType: 'non_code_development' }).workType).toBe('non_code_development');
  });

  it('rejects unknown workType values', () => {
    expect(() => agentDefinitionSchema.parse({ ...base, workType: 'data_entry' })).toThrow();
  });

  it('still accepts the approved engineer tool-call limit of 5', () => {
    expect(agentDefinitionSchema.parse({ ...base, maxToolCalls: 5 }).maxToolCalls).toBe(5);
  });
});
