import type { LayoutGraph, LayoutModel, LayoutModelEdge, LayoutModelNode, Side } from '@mermaid-js/core/layout'
import { getMindmapNodeStructure } from './editMindmapNode'

// A mindmap's numeric IDs are preorder indices. Keep a small, detached
// snapshot, never Mermaid's DOM selections, callbacks or diagram config.
interface Point { x: number; y: number }
interface Size { width: number; height: number }
interface Branch extends Size { parent: number; label: string; shape: string }
export type Position = Branch & Point & { canvasWidth?: number; canvasHeight?: number }
export interface RadialState { previous?: Position[]; positions?: Position[] }

const side = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)

// Separating axes for a segment and a box: x, y and the segment normal.
function through(a: Point, b: Point, box: Position) {
  const w = box.width / 2 + 7
  const h = box.height / 2 + 7
  return Math.max(a.x, b.x) >= box.x - w && Math.min(a.x, b.x) <= box.x + w &&
    Math.max(a.y, b.y) >= box.y - h && Math.min(a.y, b.y) <= box.y + h &&
    Math.abs(side(a, b, box)) <= w * Math.abs(b.y - a.y) + h * Math.abs(b.x - a.x)
}

function fits(leaf: Position, fixed: Position[], parent: Position) {
  for (const b of fixed) {
    if (Math.abs(b.x - leaf.x) < (b.width + leaf.width) / 2 + 14 &&
        Math.abs(b.y - leaf.y) < (b.height + leaf.height) / 2 + 14) return false
    if (b !== parent && through(parent, leaf, b)) return false
    const a = fixed[b.parent]
    if (!a) continue
    if (through(a, b, leaf)) return false
    if (a !== parent && b !== parent && side(parent, leaf, a) * side(parent, leaf, b) < 0 &&
        side(a, b, parent) * side(a, b, leaf) < 0) return false
  }
  return true
}

function locate(leaf: Branch, fixed: Position[], parent: Position, prior?: Position, valid?: (point: Point, leaf: Branch) => boolean) {
  if (prior) {
    // A slightly wider label often needs only a few pixels of clearance.
    for (const gap of [0, 4, 8, 12, 16]) {
      for (const [x, y] of [[gap, 0], [-gap, 0], [0, gap], [0, -gap]]) {
        const point = { x: prior.x + x, y: prior.y + y }
        if ((!valid || valid(point, leaf)) && fits({ ...point, ...leaf }, fixed, parent)) return point
      }
    }
  }
  const root = fixed[parent.parent]
  const out = root ? Math.atan2(parent.y - root.y, parent.x - root.x) : 0
  const left = Math.min(...fixed.map(n => n.x - n.width / 2))
  const right = Math.max(...fixed.map(n => n.x + n.width / 2))
  const top = Math.min(...fixed.map(n => n.y - n.height / 2))
  const bottom = Math.max(...fixed.map(n => n.y + n.height / 2))
  let best: Point | undefined
  let score = Infinity
  // Prefer existing whitespace, short outward links and the provisional
  // editor position. A bounded search keeps even a crowded hub responsive.
  for (let i = -18; i < 18; i++) {
    const angle = out + i * Math.PI / 18
    const dx = Math.cos(angle), dy = Math.sin(angle)
    const reach = (n: Size) => Math.min(n.width / Math.abs(dx), n.height / Math.abs(dy)) / 2
    for (const gap of [48, 76, 108, 150]) {
      const d = reach(parent) + reach(leaf) + gap
      const x = parent.x + d * dx, y = parent.y + d * dy
      const growth = Math.max(0, left - x + leaf.width / 2, x + leaf.width / 2 - right) +
        Math.max(0, top - y + leaf.height / 2, y + leaf.height / 2 - bottom)
      // Growing the bounds can rescale every existing label in fit mode.
      const cost = 6 * growth + gap + Math.abs(i) * 4 + (prior ? Math.hypot(prior.x - x, prior.y - y) : 0)
      if (cost >= score || (valid && !valid({ x, y }, leaf)) || !fits({ ...leaf, x, y }, fixed, parent)) continue
      best = { x, y }
      score = cost
    }
  }
  return best
}

// Reuse only a single added/renamed leaf. Compare the entire tree, including
// parents after index shifts. Moving branches or changing style gets a fresh layout.
export function stablePoints(next: Branch[], last: Position[], valid?: (point: Point, leaf: Branch) => boolean) {
  const shift = next.length - last.length
  if (shift !== 0 && shift !== 1) return
  const same = (a: Branch, b: Branch | undefined, parent: number) => b &&
    a.parent === parent && a.label === b.label && a.shape === b.shape &&
    a.width === b.width && a.height === b.height
  const index = next.findIndex((n, i) => !same(n, last[i], last[i]?.parent))
  if (index < 0) return last
  if (!index || next[index + 1]?.parent === index || (!shift && next[index].parent !== last[index].parent)) return
  for (let i = index + 1; i < next.length; ++i) {
    const old = last[i - shift]
    if (!same(next[i], old, old.parent >= index ? old.parent + shift : old.parent)) return
  }
  const fixed = shift ? last : last.filter((_, i) => i !== index)
    .map(n => n.parent > index ? { ...n, parent: n.parent - 1 } : n)
  const leaf = next[index]
  const point = locate(leaf, fixed, fixed[leaf.parent], shift ? undefined : last[index], valid)
  if (point) return next.map((_, i) => i === index ? point : last[i > index ? i - shift : i])
}

function reconnect(graph: LayoutGraph, points: Point[], previous: Position, padding: number): LayoutModel | undefined {
  let width = previous.canvasWidth ?? 0, height = previous.canvasHeight ?? 0
  const nodes = new Map<string, LayoutModelNode>()
  graph.nodes.forEach((node, i) => {
    const { x, y } = points[i]
    width = Math.max(width, x + node.width / 2 + padding)
    height = Math.max(height, y + node.height / 2 + padding)
    nodes.set(node.id, { x, y, width: node.width, height: node.height })
  })
  const edges = new Map<string, LayoutModelEdge>()
  for (const edge of graph.edges) {
    const a = nodes.get(edge.source)!, b = nodes.get(edge.target)!
    const dx = b.x - a.x, dy = b.y - a.y
    if (!dx && !dy) return
    const horizontal = Math.abs(dx) >= Math.abs(dy)
    const sourceSide: Side = horizontal ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'bottom' : 'top')
    const targetSide: Side = horizontal ? (dx >= 0 ? 'left' : 'right') : (dy >= 0 ? 'top' : 'bottom')
    const boundary = (box: LayoutModelNode, x: number, y: number) => {
      const t = Math.min(x ? box.width / 2 / Math.abs(x) : Infinity, y ? box.height / 2 / Math.abs(y) : Infinity)
      return { x: box.x + x * t, y: box.y + y * t, axis: horizontal ? 'h' as const : 'v' as const }
    }
    edges.set(edge.id, { points: [boundary(a, dx, dy), boundary(b, -dx, -dy)], ports: { source: sourceSide, target: targetSide } })
  }
  return { nodes, edges, width, height, groups: new Map(), direction: graph.direction }
}

/** Mermaid 13 supplies measured boxes before placement. Only ask its tree
 * engine for a fresh layout when an edit cannot keep the prior geometry. */
export function radialLayout(graph: LayoutGraph, source: string, state: RadialState,
  tree: (input: LayoutGraph) => LayoutModel): LayoutModel {
  const { nodes, edges } = graph
  const structure = getMindmapNodeStructure(source)
  if (structure.length !== nodes.length || graph.groups.length) return tree(graph)
  // Reserve space once, inside the engine, so another leaf need not shrink the canvas.
  const fresh = () => tree({ ...graph, diagramPadding: (graph.diagramPadding ?? 0) + 160 })
  if (!nodes.length || nodes.length > 512 || edges.length !== nodes.length - 1) return fresh()
  const index = new Map(nodes.map((node, i) => [node.id, i]))
  const parents = new Map(edges.map(edge => [edge.target, index.get(edge.source)]))
  const branches = nodes.map(({ id, width, height, shape }, i) => ({
    label: structure[i].label, parent: parents.get(id) ?? -1, shape: shape ?? '', width, height,
  }))
  if (index.size !== nodes.length || branches.some(({ width, height, parent }, i) =>
    parent >= i || (parent < 0) !== (i === 0) || !(width > 0 && height > 0 && Number.isFinite(width + height)))) return fresh()

  const padding = graph.diagramPadding ?? 10
  const valid = (p: Point, b: Branch) => p.x - b.width / 2 >= padding - .01 && p.y - b.height / 2 >= padding - .01
  const { previous } = state
  let kept: LayoutModel | undefined
  if (previous?.length) {
    const points = stablePoints(branches, previous, valid)
    if (points?.every((p, i) => valid(p, branches[i]))) kept = reconnect(graph, points, previous[0], padding)
  }
  const result = kept ?? fresh()
  const positions: Position[] = branches.map((branch, i) => {
    const { x, y } = result.nodes.get(nodes[i].id)!
    return { ...branch, x, y }
  })
  if (positions.every(p => Number.isFinite(p.x + p.y))) {
    state.positions = positions
    positions[0].canvasWidth = result.width
    positions[0].canvasHeight = result.height
  }
  return result
}
