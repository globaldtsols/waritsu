import { describe, expect, it } from 'vitest';
import { wouldCreateCycle } from './task-graph';

describe('wouldCreateCycle', () => {
  const edges = [
    { taskId: 'b', dependsOnTaskId: 'a' },
    { taskId: 'c', dependsOnTaskId: 'b' },
  ];

  it('rejects self dependencies and indirect cycles', () => {
    expect(wouldCreateCycle(edges, 'a', 'a')).toBe(true);
    expect(wouldCreateCycle(edges, 'a', 'c')).toBe(true);
  });

  it('accepts acyclic dependencies', () => {
    expect(wouldCreateCycle(edges, 'c', 'a')).toBe(false);
    expect(wouldCreateCycle(edges, 'd', 'c')).toBe(false);
  });
});
