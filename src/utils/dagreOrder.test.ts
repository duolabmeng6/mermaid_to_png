import { expect, it } from 'vitest'
import * as fc from 'fast-check'
import { Graph } from 'dagre-d3-es/src/graphlib/graph.js'
import { layout } from 'dagre-d3-es/src/dagre/layout.js'

interface Box {
  width: number
  height: number
  x: number
  y: number
  domId: string
}
type Link = [string, string, number?]
const direction = fc.constantFrom('TB', 'BT', 'LR', 'RL')
const names = ['17', '9', 'A_11', '2', 'A-b', 'P', '007', 'Z', '123', 'XX', 'S_0', '叶']

// Exercise the actual resolved dependency. A missing or stale pnpm patch must fail CI.
function draw(dir: string, ids: string[], edges: Link[], salt: number, orderedRoutes: string[][] = []) {
  const g = new Graph<
    { rankdir: string },
    Box,
    { width: number; height: number; selfLoop?: { order: number }; points?: { x: number; y: number }[] }
  >({ compound: true, multigraph: true })
  g.setGraph({ rankdir: dir })
  for (const [i, id] of ids.entries()) {
    g.setNode(id, {
      domId: 'mermaid-flowchart-' + id + '-' + i,
      x: NaN,
      y: NaN,
      width: 40 + ((salt + 41 * i) % 163),
      height: 20 + ((salt + 31 * i) % 90),
    })
  }
  for (const [i, [a, b, label]] of edges.entries()) {
    if (a === b && salt % 2 === 0) {
      const intermediate = [a + '---' + a + '---1', a + '---' + a + '---2']
      for (const domId of intermediate) g.setNode(domId, { domId, x: NaN, y: NaN, width: 10, height: 10 })
      const route = [a, ...intermediate, b]
      for (let j = 0; j < 3; j++)
        g.setEdge(route[j], route[j + 1], { width: 0, height: 0, selfLoop: { order: j } }, 'loop' + j)
    } else g.setEdge(a, b, { width: label ?? 0, height: label ? 18 : 0 }, i.toString())
  }
  layout(g, {})
  for (const edge of g.edges()) {
    const points = g.edge(edge)!.points!
    if (!points.length || !points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)))
      throw Error('edge missing')
  }
  const vertical = dir === 'LR' || dir === 'RL'
  for (const targets of orderedRoutes) {
    let previous = -Infinity
    for (const target of targets) {
      const edge = g.inEdges(target)![0]
      const route = g.edge(edge)!.points!
      const middle = route[Math.floor(route.length / 2)]
      const position = vertical ? middle.y : middle.x
      expect(position, JSON.stringify({ target, route })).toBeGreaterThan(previous)
      previous = position
    }
  }
  return (id: string) => {
    const node = g.node(id)!
    const center = vertical ? node.y : node.x
    const half = (vertical ? node.height : node.width) / 2
    return { start: center - half, end: center + half, rank: vertical ? node.x : node.y }
  }
}

function checkOrder(box: ReturnType<typeof draw>, children: string[]) {
  let last = -Infinity
  if (!children.length) return
  const rank = box(children[0]).rank
  for (const id of children) {
    const current = box(id)
    expect(current.rank).toBeCloseTo(rank)
    expect(current.start, JSON.stringify({ id, children, last, current })).toBeGreaterThan(last)
    last = current.end
  }
}

it('Tab 前后的随机树与森林按出边保序，任意声明顺序、方向、尺寸和标签不影响结果', async () => {
  const records = fc.array(fc.record({ parent: fc.nat(), sorting: fc.nat(), label: fc.nat(140) }), {
    minLength: 5,
    maxLength: names.length,
  })
  await fc.assert(
    fc.property(direction, records, fc.nat(), (dir, items, salt) => {
      const ids = items
        .map((item, i) => ({ ...item, id: names[i] }))
        .sort((a, b) => a.sorting - b.sorting)
        .map((item) => item.id)
      const links: Link[] = []
      const groups = new Map<string, string[]>()
      for (const [i, { parent, label }] of items.entries()) {
        if (i === 0 || (i > 3 && parent % 5 === 0)) continue
        const p = names[i <= 3 ? 0 : parent % i]
        links.push([p, names[i], label])
        if (!groups.has(p)) groups.set(p, [])
        groups.get(p)!.push(names[i])
      }
      const selected = names[1 + (salt % (items.length - 1))]
      const before = draw(dir, ids, links, salt)
      const after = draw(dir, [...ids, 'newNode1'], [...links, [selected, 'newNode1']], salt)
      for (const children of groups.values()) {
        checkOrder(before, children)
        checkOrder(after, children)
      }
      checkOrder(after, [...(groups.get(selected) ?? []), 'newNode1'])
    }),
    { numRuns: 100 },
  )
})

it('平行边或自环不应把同一父节点的子节点挤到另一侧', async () => {
  await fc.assert(
    fc.property(
      direction,
      fc.nat(2),
      fc.nat(2),
      fc.boolean(),
      fc.nat(80),
      (dir, selected, extra, loop, salt) => {
        const ids = ['B', 'C', 'P', 'A']
        const children = ['A', 'B', 'C']
        const links: Link[] = children.map((id) => ['P', id])
        links.push([loop ? children[extra] : 'P', children[extra], salt])
        checkOrder(draw(dir, ids, links, salt), children)
        checkOrder(draw(dir, [...ids, 'N'], [...links, [children[selected], 'N']], salt), children)
      },
    ),
    { numRuns: 80 },
  )
})

// B has a feedback link through D. After pinning C,D,X,Y, Dagre previously
// kept the old order of the next rank, crossing C→E with X→N.
it('带返回箭头的流程中，给第三个分支按 Tab 后，下一层仍按各自父节点的次序排列', () => {
  const links: Link[] = [
    ['A', 'B'],
    ['B', 'C', 16],
    ['B', 'D', 16],
    ['B', 'X'],
    ['X', 'N'],
    ['B', 'Y'],
    ['D', 'B'],
    ['C', 'E'],
    ['E', 'F'],
  ]
  const box = draw('TB', ['A', 'B', 'C', 'D', 'X', 'N', 'Y', 'E', 'F'], links, 4)
  checkOrder(box, ['C', 'D', 'X', 'Y'])
  checkOrder(box, ['E', 'N'])
})

it('同级分支带回路和多级后代时，任意方向、声明顺序、节点尺寸均不应使子树逆序', { timeout: 30000 }, async () => {
  const controls = fc.array(fc.record({ order: fc.nat(), label: fc.nat(120), count: fc.nat(3) }), {
    minLength: 3,
    maxLength: 7,
  })
  await fc.assert(
    fc.property(direction, controls, fc.nat(), fc.nat(), (dir, branches, salt, nth) => {
      const children = branches.map((_, i) => 'branch' + i)
      const links: Link[] = [['start', 'choice']]
      const rows = [children, [] as string[], [] as string[]]
      for (const [i, { count, label }] of branches.entries()) {
        const child = children[i]
        links.push(['choice', child, label])
        for (let j = 0; j < count; j++) {
          const id = child + 'item' + j
          links.push([child, id, j % 2 ? label : 0], [id, id + 'tail'])
          rows[1].push(id)
          rows[2].push(id + 'tail')
        }
      }
      links.push([children[nth % children.length], 'choice'])
      const permuted = branches
        .map(({ order }, i) => ({ order, i }))
        .sort((a, b) => a.order - b.order)
        .map(({ i }) => children[i])
      const ids = ['start', 'choice', ...permuted, ...rows[1].slice().reverse(), ...rows[2].slice().reverse()]
      const coords = draw(dir, ids, links, salt, rows)
      for (const row of rows) checkOrder(coords, row)
    }),
    { numRuns: 160, seed: 24547 },
  )
})

it('回到子节点的反馈箭头或额外入边不打断唯一一组同层出边的顺序', async () => {
  const children = ['X', 'Y', 'Z']
  await fc.assert(
    fc.property(
      direction,
      fc.shuffledSubarray(children, { minLength: 3 }),
      fc.nat(2),
      fc.nat(2),
      fc.nat(3),
      fc.nat(80),
      (dir, ids, extra, selected, variant, salt) => {
        const branch = children[extra]
        const incoming: Link[][] = [
          [
            [branch, 'D'],
            ['D', branch],
          ],
          [
            [branch, 'D'],
            ['D', 'E'],
            ['E', branch],
          ],
          [['S', branch]],
          [
            ['S', 'Q'],
            ['Q', branch],
          ],
        ]
        const links: Link[] = [['S', 'P'], ['P', 'X'], ['P', 'Y'], ['P', 'Z'], ...incoming[variant]]
        const names = [...new Set(['S', 'P', ...ids, ...incoming[variant].flatMap(([a, b]) => [a, b])])]
        checkOrder(draw(dir, names, links, salt), children)
        checkOrder(draw(dir, [...names, 'NEW'], [...links, [children[selected], 'NEW']], salt), children)
      },
    ),
    { numRuns: 120, seed: 442318 },
  )
})
