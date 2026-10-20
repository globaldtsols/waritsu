export type DependencyEdge = { taskId: string; dependsOnTaskId: string };

export function wouldCreateCycle(edges: DependencyEdge[], taskId: string, dependsOnTaskId: string): boolean {
  if (taskId === dependsOnTaskId) return true;
  const next = new Map<string, string[]>();
  for (const edge of edges) next.set(edge.taskId, [...(next.get(edge.taskId) ?? []), edge.dependsOnTaskId]);
  const pending = [dependsOnTaskId];
  const seen = new Set<string>();
  while (pending.length) {
    const current = pending.pop()!;
    if (current === taskId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    pending.push(...(next.get(current) ?? []));
  }
  return false;
}
