import type { FlowRun } from './flowRun'

// A valid rejection cycle can still reach an exit. Find strongly connected
// components, then report only components with internal edges and no way out.
// Use iterative traversals so even a 5,000-edge flow fits the browser stack.
function closedLoops({ labels, edges, outgoing }: FlowRun) {
  const incoming = new Map(Array.from(labels.keys(), id => [id, [] as string[]]))
  for (const edge of edges) incoming.get(edge.to)!.push(edge.from)
  const order: string[] = []
  const seen = new Set<string>()
  for (const id of labels.keys()) {
    if (seen.has(id)) continue
    const stack = [{ id, index: 0 }]
    seen.add(id)
    while (stack.length) {
      const step = stack.at(-1)!
      const edge = edges[outgoing.get(step.id)![step.index++]]
      if (!edge) {
        stack.pop()
        order.push(step.id)
      } else if (!seen.has(edge.to)) {
        seen.add(edge.to)
        stack.push({ id: edge.to, index: 0 })
      }
    }
  }
  const traps: string[][] = []
  seen.clear()
  for (const id of order.reverse()) {
    if (seen.has(id)) continue
    const group = new Set([id])
    seen.add(id)
    for (const member of group) for (const from of incoming.get(member)!) {
      if (seen.has(from)) continue
      seen.add(from)
      group.add(from)
    }
    if (!outgoing.get(id)!.length) continue
    const hasExit = Array.from(group).some(node => outgoing.get(node)!.some(i => !group.has(edges[i].to)))
    if (!hasExit) traps.push(Array.from(group))
  }
  return traps
}

export function inspectRoutes(run: FlowRun, start?: string) {
  if (run.error) return { unreachable: [] as string[], traps: [] as string[][] }
  // Before a particular entry has been chosen, allow every genuine entry.
  const reachable = new Set(start && run.labels.has(start) ? [start] : run.starts)
  for (const id of reachable) for (const i of run.outgoing.get(id)!) reachable.add(run.edges[i].to)
  return {
    unreachable: Array.from(run.labels.keys()).filter(id => !reachable.has(id)),
    traps: closedLoops(run),
  }
}
