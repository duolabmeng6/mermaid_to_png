import { expect, it } from 'vitest'
import * as fc from 'fast-check'
import { countCrossings, layered, layoutSettings, validateLayout, type Dir } from '@mermaid-js/core/layout'

type Link = [string, string, number?]
const direction = fc.constantFrom<Dir>('TB', 'BT', 'LR', 'RL')
const names = ['17', '9', 'A_11', '2', 'A-b', 'P', '007', 'Z', '123', 'XX', 'S_0', '叶']

// Exercise the actual resolved dependency. A missing or stale pnpm patch must fail CI.
function draw(direction: Dir, ids: string[], links: Link[], salt: number, orderedRoutes: string[][] = []) {
  const nodes = ids.map((id, i) => ({
    id,
    width: 40 + ((salt + 41 * i) % 163),
    height: 20 + ((salt + 31 * i) % 90),
  }))
  const edges = links.map(([source, target, width], i) => ({
    id: String(i), source, target, minLen: 1,
    label: width ? { width, height: 18 } : undefined,
  }))
  const graph = { direction, nodes, edges, groups: [], ...layoutSettings(), __studioKeepSiblingOrder: true }
  const result = layered(graph)
  const vertical = direction === 'LR' || direction === 'RL'
  for (const { id } of edges) {
    const route = result.edges.get(id)?.points
    if (!route?.length || !route.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)))
      throw Error('edge missing')
  }
  for (const targets of orderedRoutes) {
    let previous = -Infinity
    for (const target of targets) {
      const id = edges.find(edge => edge.target === target)!.id
      const route = result.edges.get(id)!.points
      const middle = route[Math.floor(route.length / 2)]
      const position = vertical ? middle.y : middle.x
      expect(position, JSON.stringify({ target, route })).toBeGreaterThan(previous)
      previous = position
    }
  }
  return (id: string) => {
    const node = result.nodes.get(id)!
    const center = vertical ? node.y : node.x
    const half = (vertical ? node.height : node.width) / 2
    const sign = direction === 'BT' || direction === 'RL' ? 1 : -1
    const rank = vertical ? node.x : node.y
    const front = rank + sign * (vertical ? node.width : node.height) / 2
    return { start: center - half, end: center + half, rank, front }
  }
}

function checkOrder(box: ReturnType<typeof draw>, children: string[]) {
  let last = -Infinity
  if (!children.length) return
  // Layered centers internal rows and aligns terminal rows at the incoming edge.
  const first = box(children[0])
  const axis = children.every(id => Math.abs(box(id).rank - first.rank) < 0.005) ? 'rank' : 'front'
  for (const id of children) {
    const current = box(id)
    expect(current[axis]).toBeCloseTo(first[axis])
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

// The first and last branch also feed each other's output. Reordering just the
// top row after crossing reduction used to turn one crossing into 21 at size 12.
it.each(['TB', 'BT', 'LR', 'RL'] as const)('%s 交叉汇合带返回边时不破坏分层引擎的减交叉结果', direction => {
  for (const size of [4, 7, 12, 20]) {
    const links: [string, string][] = []
    for (let i = 1; i <= size; i++) links.push(['S', 'A' + i], ['A' + i, 'B' + i], ['B' + i, 'T'])
    links.push(['A1', 'B' + size], ['A' + size, 'B1'], ['T', 'S'])
    const nodes = [...new Set(links.flat())].map(id => ({ id, width: 130, height: 40 }))
    const edges = links.map(([source, target], i) => ({ id: String(i), source, target, minLen: 1 }))
    const graph = { direction, nodes, edges, groups: [], ...layoutSettings() }
    const ordered = { ...graph, __studioKeepSiblingOrder: true }
    const model = layered(ordered)
    expect(validateLayout(graph, model)).toEqual([])
    expect(countCrossings(model)).toBeLessThanOrEqual(countCrossings(layered(graph)))
    if (direction === 'TB' && size === 12) expect(countCrossings(model)).toBe(1)
  }
})
