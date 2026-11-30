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

  it('keeps an explicit workType overriding role derivation', () => {
    // #68 安全設計の要: engineer（既定 code_development=480 分セル）を明示指定で
    // non_code_development（240 分セル）へ降格でき、逆方向（pm→code_development）も通る。
    expect(agentDefinitionSchema.parse({ ...base, workType: 'non_code_development' }).workType).toBe('non_code_development');
    expect(agentDefinitionSchema.parse({ ...base, role: 'pm', workType: 'code_development' }).workType).toBe('code_development');
  });

  it('bounds maxToolCalls to the contract range (P13 approved value 5 is in range)', () => {
    expect(agentDefinitionSchema.parse({ ...base, maxToolCalls: 20 }).maxToolCalls).toBe(20);
    expect(() => agentDefinitionSchema.parse({ ...base, maxToolCalls: 21 })).toThrow();
  });

  it('rejects unknown workType values', () => {
    expect(() => agentDefinitionSchema.parse({ ...base, workType: 'data_entry' })).toThrow();
  });
});
