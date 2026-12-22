import type { LayoutGraph, LayoutModel, LayoutModelEdge, LayoutModelNode, Side } from '@mermaid-js/core/layout'
import { getMindmapNodeStructure } from './editMindmapNode'
import { radialLayout, type Graph, type Layout, type Position } from './radialLayout'

/** Adapt the existing stable mindmap placement to Mermaid 13's layout model. */
export function radialLayout13(graph: LayoutGraph, base: LayoutModel, source: string,
  radial: ReturnType<typeof radialLayout>, previous?: Position[]): LayoutModel {
  const structure = getMindmapNodeStructure(source)
  if (structure.length !== graph.nodes.length || graph.groups.length || graph.nodes.some(node => !base.nodes.has(node.id))) return base
  // Keep room around the initial map so a new branch can use existing canvas
  // without moving or rescaling all the other nodes.
  const reserve = 160
  const shift = <T extends { x: number; y: number }>(point: T): T => ({ ...point, x: point.x + reserve, y: point.y + reserve })
  base = { ...base, width: base.width + reserve * 2, height: base.height + reserve * 2,
    nodes: new Map([...base.nodes].map(([id, node]) => [id, shift(node)])),
    edges: new Map([...base.edges].map(([id, edge]) => [id, { ...edge,
      points: edge.points.map(shift), label: edge.label && shift(edge.label),
      startLabel: edge.startLabel && shift(edge.startLabel), endLabel: edge.endLabel && shift(edge.endLabel),
    }])),
  }
  const index = new Map(graph.nodes.map((node, i) => [node.id, i]))
  if (graph.edges.some(edge => !index.has(edge.source) || !index.has(edge.target))) return base
  const input: Graph = {
    nodes: graph.nodes.map((node, i) => {
      const box = base.nodes.get(node.id)!
      return { id: String(i), label: structure[i].label, shape: node.shape ?? '', width: box.width, height: box.height }
    }),
    edges: graph.edges.map((edge, i) => ({ id: String(i), start: String(index.get(edge.source)), end: String(index.get(edge.target)) })),
  }
  if (input.nodes.some(node => !Number.isFinite(node.width + node.height))) return base
  let fresh = false
  const fallback = (): Layout => {
    fresh = true
    return { nodes: graph.nodes.map((node, i) => ({ id: String(i), ...base.nodes.get(node.id)! })), edges: [] }
  }
  const padding = graph.diagramPadding ?? 10
  const result = radial.placeBranchesSync(input, fallback, (point, leaf) => point.x - leaf.width / 2 >= padding - .01 && point.y - leaf.height / 2 >= padding - .01)
  const positions = radial.positions
  if (!positions?.length || result.nodes.length !== graph.nodes.length) return base
  if (fresh) {
    positions[0].canvasWidth = base.width
    positions[0].canvasHeight = base.height
    return base
  }
  const nodes = new Map<string, LayoutModelNode>()
  graph.nodes.forEach((node, i) => nodes.set(node.id, { ...base.nodes.get(node.id)!, x: result.nodes[i].x, y: result.nodes[i].y }))
  const width = Math.max(previous?.[0]?.canvasWidth ?? 0, ...result.nodes.map((point, i) => point.x + input.nodes[i].width / 2 + padding))
  const height = Math.max(previous?.[0]?.canvasHeight ?? 0, ...result.nodes.map((point, i) => point.y + input.nodes[i].height / 2 + padding))
  positions[0].canvasWidth = width
  positions[0].canvasHeight = height
  const edges = new Map<string, LayoutModelEdge>()
  for (const edge of graph.edges) {
    const a = nodes.get(edge.source)!, b = nodes.get(edge.target)!
    const dx = b.x - a.x, dy = b.y - a.y
    if (!dx && !dy) return base
    const horizontal = Math.abs(dx) >= Math.abs(dy)
    const sourceSide: Side = horizontal ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'bottom' : 'top')
    const targetSide: Side = sourceSide === 'right' ? 'left' : sourceSide === 'left' ? 'right' : sourceSide === 'top' ? 'bottom' : 'top'
    const boundary = (box: LayoutModelNode, x: number, y: number) => {
      const t = Math.min(x ? box.width / 2 / Math.abs(x) : Infinity, y ? box.height / 2 / Math.abs(y) : Infinity)
      return { x: box.x + x * t, y: box.y + y * t, axis: horizontal ? 'h' as const : 'v' as const }
    }
    edges.set(edge.id, { points: [boundary(a, dx, dy), boundary(b, -dx, -dy)], ports: { source: sourceSide, target: targetSide } })
  }
  return { ...base, nodes, edges, width, height }
}
