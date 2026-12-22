import * as fc from 'fast-check'
import { describe, it, expect, vi } from 'vitest'
import { radialLayout, type Position } from './radialLayout'

const branch = (label: string, parent: number, x = 0, y = 0, width = 80, height = 34): Position =>
  ({ label, parent, x, y, width, height, shape: 'rect' })

const initial = [
  branch('中心', -1), branch('甲', 0, 150), branch('甲一', 1, 288), branch('乙', 0, 0, 160),
  branch('乙一', 3, 0, 300), branch('丙', 0, -150),
]
const insert = (prev: Position[], index: number, leaf: Position) => {
  const next = prev.map(item => item.parent >= index ? { ...item, parent: item.parent + 1 } : item)
  next.splice(index, 0, leaf)
  return next
}
const graph = (rows: Position[]) => ({
  nodes: rows.map(({ width, height, label, shape }, i) => ({ id: String(i), width, height, label, shape })),
  edges: rows.slice(1).map(({ parent }, i) => ({ id: 'edge-' + i, start: String(parent), end: String(i + 1) })),
})
const fallback = async () => ({ nodes: [], edges: [] })
const center = ({ x, y }: Position) => ({ x, y })

describe('在原放射状布局中寻找空位', () => {
  it('首次布局交给 Mermaid，坐标快照不引用引擎元素', async () => {
    const normal = { nodes: initial.map((n, i) => ({ id: String(i), ...center(n) })), edges: [] }
    const scene = radialLayout()
    expect(await scene.placeBranches(graph(initial), async () => normal)).toBe(normal)
    normal.nodes[2].x = 400
    expect(scene.positions).toEqual(initial)
  })

  it('插到中间后重编号的分支也保留位置，连接线的起点和终点对应新编号', async () => {
    const next = insert(initial, 3, branch('新', 1))
    const scene = radialLayout(initial)
    const layout = await scene.placeBranches(graph(next), fallback)
    expect(scene.positions?.filter(n => n.label !== '新').map(center)).toEqual(initial.map(center))
    expect(layout.edges[4]).toMatchObject({ startX: 0, startY: 160, endX: 0, endY: 300 })
    const renamed = radialLayout(scene.positions)
    await renamed.placeBranches(graph(next.map(n => n.label === '新' ? { ...n, label: '已确认' } : n)), fallback)
    expect(renamed.positions?.map(center)).toEqual(scene.positions?.map(center))
  })

  it('同步布局会跳过不满足边界的候选位置，保持已有分支不动', () => {
    const next = insert(initial, 3, branch('新', 1))
    const empty = vi.fn(() => ({ nodes: [], edges: [] }))
    const unconstrained = radialLayout(initial)
    unconstrained.placeBranchesSync(graph(next), empty, () => true)
    const first = unconstrained.positions![3]
    const constrained = radialLayout(initial)
    constrained.placeBranchesSync(graph(next), empty, (point, leaf) => leaf.label !== '新' ||
      Math.hypot(point.x - first.x, point.y - first.y) > 1)
    expect(empty).not.toHaveBeenCalled()
    expect(constrained.positions?.filter(n => n.label !== '新').map(center)).toEqual(initial.map(center))
    expect(center(constrained.positions![3])).not.toEqual(center(first))
  })

  it('父级发生变化、无法确认的位置、密集或过大的图均回到引擎排版', async () => {
    const scene = radialLayout(initial)
    const busy = vi.fn(fallback)
    const shifted = insert(initial, 3, branch('新', 1))
    shifted[5].parent = 2
    const ring = [initial[0], branch('北', 0, 0, -70, 210, 44), branch('南', 0, 0, 70, 210, 44),
      branch('西', 0, -100, 0, 60, 78), branch('东', 0, 100, 0, 60, 78)]
    await radialLayout(ring).placeBranches(graph([...ring, branch('中心已无空位', 0)]), busy)
    const huge = [initial[0], ...Array.from({ length: 512 }, (_, i) => branch(String(i), 0))]
    for (const rows of [shifted, initial.slice(0, 3), huge, [...initial, branch('错', 999)]]) {
      await scene.placeBranches(graph(rows), busy)
    }
    expect(busy).toHaveBeenCalledTimes(5)
  })

  it('随机宽高和插入位置不遮挡节点，新旧连线不能穿越节点或彼此交叉', async () => {
    await fc.assert(fc.asyncProperty(fc.constantFrom([1, 0], [2, 1], [3, 1], [5, 3], [6, 5]),
      fc.integer({ min: 15, max: 240 }), fc.integer({ min: 16, max: 100 }), async ([index, parent], width, height) => {
        const rows = insert(initial, index, branch('新', parent, 0, 0, width, height))
        const scene = radialLayout(initial)
        await scene.placeBranches(graph(rows), fallback)
        const positions = scene.positions!
        const leaf = positions[index]
        expect(positions).toHaveLength(rows.length)
        const a = positions[parent]
        for (let i = 0; i < positions.length; i++) {
          if (i === index) continue
          const b = positions[i]
          expect(Math.abs(leaf.x - b.x) >= (leaf.width + b.width) / 2 + 13 ||
            Math.abs(leaf.y - b.y) >= (leaf.height + b.height) / 2 + 13).toBe(true)
          const c = positions[b.parent]
          if (c && a !== c && b !== a) {
            const cross = (x: Position, y: Position, z: Position) =>
              (y.x - x.x) * (z.y - x.y) - (z.x - x.x) * (y.y - x.y)
            expect(cross(a, leaf, b) * cross(a, leaf, c) >= 0 || cross(b, c, a) * cross(b, c, leaf) >= 0).toBe(true)
          }
          for (let t = 0; t <= 1; t += 0.025) {
            const inside = (p: Position, q: Position, r: Position) =>
              Math.abs(p.x + (q.x - p.x) * t - r.x) < r.width / 2 &&
              Math.abs(p.y + (q.y - p.y) * t - r.y) < r.height / 2
            if ((b !== a && inside(a, leaf, b)) || (c && inside(c, b, leaf))) throw new Error('连线穿过节点')
          }
        }
      }))
  })
})
