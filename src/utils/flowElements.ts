import type { FlowGraph } from './flowRun'

// Mermaid 13 exposes source IDs on the SVG groups. Paint order is not source
// order. Pair by AST identity, then by the numeric suffix on parallel edges.
export function flowElements(root: ParentNode, graph: Pick<FlowGraph, 'labels' | 'edges'>) {
  const nodes = new Map<string, SVGElement>()
  const links = new Map<number, SVGElement[]>()
  const labels = new Map<string, SVGElement>()
  const pairs = new Map<string, SVGElement[]>()
  const byId = (selector: string) => root.querySelectorAll<SVGElement>(selector)
  const shapes = byId('g.node[data-id], g.rough-node[data-id]')
  for (const node of shapes) nodes.set(node.dataset.id!, node)
  for (const label of byId('g.edgeLabel[data-id]')) labels.set(label.dataset.id!, label)
  const lines = byId('g.edge.flowchart-link[data-id]')
  for (const line of lines) {
    const pair = line.dataset.ast?.replace(/#\d+$/, '')
    if (!pair) continue
    if (!pairs.has(pair)) pairs.set(pair, [])
    pairs.get(pair)!.push(line)
  }
  const ordinal = (el: SVGElement) => Number(el.dataset.ast?.match(/#(\d+)$/)?.[1] || 1)
  for (const group of pairs.values()) group.sort((a, b) => ordinal(b) - ordinal(a))
  for (const [index, { from, to }] of graph.edges.entries()) {
    const line = pairs.get('e:' + from + '>' + to)?.pop()
    if (!line) continue
    const label = labels.get(line.dataset.id!)
    links.set(index, label ? [line, label] : [line])
  }
  const complete = lines.length === graph.edges.length && links.size === lines.length &&
    nodes.size === shapes.length && nodes.size === graph.labels.size &&
    Array.from(graph.labels.keys()).every(id => nodes.has(id))
  return { nodes, links, complete }
}
