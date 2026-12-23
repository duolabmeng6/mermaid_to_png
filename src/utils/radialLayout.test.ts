import * as fc from 'fast-check'
import { describe, it, expect, vi } from 'vitest'
import { layoutSettings, type LayoutGraph } from '@mermaid-js/core/layout'
import { tree } from '@mermaid-js/core/layout/tree'
import { radialLayout, stablePoints, type Position, type RadialState } from './radialLayout'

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
const graph = (rows: Position[]): LayoutGraph => ({
  ...layoutSettings(), direction: 'LR', groups: [], diagramPadding: 10,
  nodes: rows.map(({ width, height, shape }, i) => ({ id: 'node-' + i, width, height, shape })),
  edges: rows.slice(1).map(({ parent }, i) => ({
    id: 'edge-' + i, source: 'node-' + parent, target: 'node-' + (i + 1), minLen: 1,
  })),
})
function source(rows: Position[]) {
  const depth: number[] = []
  return 'mindmap\n' + rows.map(({ parent, label }, i) => {
    depth[i] = (depth[parent] ?? 0) + 1
    return '  '.repeat(depth[i]) + label
  }).join('\n')
}
const center = ({ x, y }: { x: number; y: number }) => ({ x, y })
const padded = (rows: Position[]) => rows.map(n => ({ ...n, x: n.x + 500, y: n.y + 500 }))

describe('在原放射状布局中寻找空位', () => {
  it('首次布局交给 Mermaid，坐标快照不引用引擎元素', () => {
    const scene: RadialState = {}
    const input = graph(initial)
    const normal = tree(input)
    const layout = radialLayout(input, source(initial), scene, tree)
    expect(layout.width).toBe(normal.width + 320)
    expect(layout.height).toBe(normal.height + 320)
    const original = [...normal.nodes.values()].map(n => ({ x: n.x + 160, y: n.y + 160 }))
    layout.nodes.get('node-2')!.x = 400
    expect(scene.positions?.map(center)).toEqual(original)
    expect(input.diagramPadding).toBe(10)
  })

  it('插到中间后重编号的分支也保留位置，连接线的起点和终点对应新编号', () => {
    const next = insert(initial, 3, branch('新', 1))
    const scene: RadialState = { previous: padded(initial) }
    const fallback = vi.fn(tree)
    const layout = radialLayout(graph(next), source(next), scene, fallback)
    expect(scene.positions?.filter(n => n.label !== '新').map(center)).toEqual(padded(initial).map(center))
    expect(layout.edges.get('edge-4')).toMatchObject({
      points: [{ x: 500, y: 677 }, { x: 500, y: 783 }], ports: { source: 'bottom', target: 'top' },
    })
    const renamed: RadialState = { previous: scene.positions }
    const updated = next.map(n => n.label === '新' ? { ...n, label: '已确认' } : n)
    radialLayout(graph(updated), source(updated), renamed, fallback)
    expect(renamed.positions?.map(center)).toEqual(scene.positions?.map(center))
    expect(fallback).not.toHaveBeenCalled()
  })

  it('同步布局会跳过不满足边界的候选位置，保持已有分支不动', () => {
    const next = insert(initial, 3, branch('新', 1))
    const first = stablePoints(next, initial)![3]
    const constrained = stablePoints(next, initial, (point, leaf) => leaf.label !== '新' ||
      Math.hypot(point.x - first.x, point.y - first.y) > 1)!
    expect(constrained.filter((_, i) => i !== 3).map(center)).toEqual(initial.map(center))
    expect(center(constrained[3])).not.toEqual(center(first))
  })

  it('父级发生变化、无法确认的位置、密集或过大的图均回到引擎排版', () => {
    const busy = vi.fn(tree)
    const shifted = insert(initial, 3, branch('新', 1))
    shifted[5].parent = 2
    const ring = [initial[0], branch('北', 0, 0, -70, 210, 44), branch('南', 0, 0, 70, 210, 44),
      branch('西', 0, -100, 0, 60, 78), branch('东', 0, 100, 0, 60, 78)]
    const crowded = [...ring, branch('中心已无空位', 0)]
    radialLayout(graph(crowded), source(crowded), { previous: padded(ring) }, busy)
    const huge = [initial[0], ...Array.from({ length: 512 }, (_, i) => branch(String(i), 0))]
    for (const rows of [shifted, initial.slice(0, 3), huge])
      radialLayout(graph(rows), source(rows), { previous: padded(initial) }, busy)
    const malformed = [...initial, branch('错', 999)]
    expect(() => radialLayout(graph(malformed), source(malformed), { previous: padded(initial) }, busy)).toThrow()
    expect(busy).toHaveBeenCalledTimes(5)
  })

  it('随机宽高和插入位置不遮挡节点，新旧连线不能穿越节点或彼此交叉', async () => {
    await fc.assert(fc.asyncProperty(fc.constantFrom([1, 0], [2, 1], [3, 1], [5, 3], [6, 5]),
      fc.integer({ min: 15, max: 240 }), fc.integer({ min: 16, max: 100 }), async ([index, parent], width, height) => {
        const rows = insert(initial, index, branch('新', parent, 0, 0, width, height))
        const scene: RadialState = { previous: padded(initial) }
        const fallback = vi.fn(tree)
        const layout = radialLayout(graph(rows), source(rows), scene, fallback)
        expect(fallback).not.toHaveBeenCalled()
        expect(layout.edges.size).toBe(rows.length - 1)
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
