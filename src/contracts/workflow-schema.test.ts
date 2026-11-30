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
    const parsed = agentDefinitionSchema.parse({ ...base, role: 'pm', workType: 'non_code_development' });
    expect(parsed.workType).toBe('non_code_development');
    expect(parsed.maxToolCalls).toBe(5); // P13 承認値（engineer 5）が契約レンジ内であること
  });

  it('rejects unknown workType values', () => {
    expect(() => agentDefinitionSchema.parse({ ...base, workType: 'data_entry' })).toThrow();
  });
});
