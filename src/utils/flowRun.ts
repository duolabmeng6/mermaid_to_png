import type { flowchartStructure } from './editFlowchartNode'

export type FlowGraph = ReturnType<typeof flowchartStructure>
export type FlowRun = ReturnType<typeof createRun>

// An edge index is a user choice, even if two paths share the same target.
export function createRun({ labels, edges, partial }: FlowGraph) {
  const outgoing = new Map(Array.from(labels.keys(), id => [id, [] as number[]]))
  const entries = new Set(labels.keys())
  for (const [i, edge] of edges.entries()) {
    outgoing.get(edge.from)?.push(i)
    entries.delete(edge.to)
  }
  const error = partial || !labels.size
    ? '暂时无法完整识别这张图。请用有明确节点和连线的流程图演练。'
    : edges.some(edge => !edge.arrow.endsWith('>') || edge.arrow.startsWith('<'))
      ? '这张图包含双向或无箭头的连线。请先改成单向箭头，明确每一步的走向。' : ''
  return { labels, edges, outgoing, error, starts: Array.from(entries.size ? entries : labels.keys()) }
}

export function traceRun(run: FlowRun, start: string, route: readonly number[]) {
  if (run.error || !run.labels.has(start)) return null
  const steps = [start]
  for (const i of route) {
    const edge = run.edges[i]
    if (!edge || edge.from !== steps.at(-1)) return null
    steps.push(edge.to)
  }
  return steps
}
