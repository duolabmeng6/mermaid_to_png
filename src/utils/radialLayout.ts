// A mindmap's numeric IDs are preorder indices. Keep a small, detached
// snapshot, never Mermaid's DOM selections, callbacks or diagram config.
interface Point { x: number; y: number }
interface Size { width: number; height: number }
interface Branch extends Size { parent: number; label: string; shape: string }
export type Position = Branch & Point & { canvasWidth?: number; canvasHeight?: number }
export interface Graph {
  nodes: Array<Size & { id: string; label: string; shape: string }>
  edges: Array<{ id: string; start: string; end: string }>
}
export interface Layout {
  nodes: Array<Point & { id: string }>
  edges: Array<{ id: string; startX: number; startY: number; midX: number; midY: number; endX: number; endY: number }>
}

function measure({ nodes, edges }: Graph) {
  if (!nodes.length || nodes.length > 512 || edges.length !== nodes.length - 1) return
  const parents = new Map(edges.map(edge => [edge.end, Number(edge.start)]))
  const result: Branch[] = []
  for (const { id, label, shape, width, height } of nodes) {
    const i = result.length
    const parent = parents.get(id) ?? -1
    if (id !== String(i) || !Number.isInteger(parent) || parent >= i || (parent < 0) !== (i === 0) ||
        !(width > 0 && height > 0 && Number.isFinite(width + height))) return
    result.push({ label, shape, width, height, parent })
  }
  return result
}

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
function reuse(next: Branch[], last: Position[], valid?: (point: Point, leaf: Branch) => boolean) {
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

function connect(data: Graph, points: Point[]): Layout {
  return {
    nodes: data.nodes.map(({ id }, i) => ({ id, x: points[i].x, y: points[i].y })),
    edges: data.edges.map(({ id, start, end }) => {
      const a = points[Number(start)], b = points[Number(end)]
      return { id, startX: a.x, startY: a.y, midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2, endX: b.x, endY: b.y }
    }),
  }
}

export function radialLayout(previous?: Position[]) {
  let positions: Position[] | undefined
  function remember(branches: Branch[], result: Layout) {
    if (result.nodes.length === branches.length &&
        result.nodes.every(({ id, x, y }, i) => id === String(i) && Number.isFinite(x + y))) {
      positions = result.nodes.map(({ x, y }, i) => ({ ...branches[i], x, y }))
    }
    return result
  }
  async function placeBranches(data: Graph, fallback: () => Promise<Layout>) {
    const branches = measure(data)
    if (!branches) return fallback()
    const points = previous && reuse(branches, previous)
    const result = points ? connect(data, points) : await fallback()
    return remember(branches, result)
  }
  function placeBranchesSync(data: Graph, fallback: () => Layout, valid: (point: Point, leaf: Branch) => boolean) {
    const branches = measure(data)
    if (!branches) return fallback()
    const points = previous && reuse(branches, previous, valid)
    const acceptable = !!points && points.every((point, i) => valid(point, branches[i]))
    return remember(branches, acceptable ? connect(data, points!) : fallback())
  }
  return { placeBranches, placeBranchesSync, get previous() { return previous }, get positions() { return positions } }
}
