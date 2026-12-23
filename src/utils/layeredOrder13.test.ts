import { beforeAll, describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import mermaid from 'mermaid'
import { studioLayered } from './layeredLayout'
import { layered, type LayoutGraph, type LayoutModel } from '@mermaid-js/core/layout'

let latest: LayoutModel | undefined
beforeAll(() => {
  const layout = studioLayered(layered)
  mermaid.registerLayoutLoaders([{ name: 'studio-test-order', loader: async () => (graph, context) => {
    latest = layout(graph, context)
    return latest
  } }])
  mermaid.initialize({ startOnLoad: false, layout: 'studio-test-order' })
})

describe('Mermaid 13 流程图兄弟顺序', () => {
  it('改色沿用节点坐标，文字与样式独立更新，尺寸、方向和连接变化都要重排', async () => {
    const diagram = 'flowchart TD\nA[提交] --> B[复核]\nB --> C[归档]'
    const first = await mermaid.render('original', diagram)
    const placement = latest
    expect(placement).toBeDefined()
    const { svg } = await mermaid.render('painted', diagram + '\nstyle B fill:#ffaacc')
    expect(latest).toBe(placement)
    expect(svg).toContain('#ffaacc')
    expect(first.svg).not.toContain('#ffaacc')
    const changed = await mermaid.render('edited', diagram.replace('复核', '审批'))
    expect(changed.svg).toContain('审批')
    expect(changed.svg).not.toContain('复核')
    for (const change of [diagram.replace('复核', '报销申请金额与凭据复核'),
      diagram.replace('TD', 'LR'), diagram.replace('B --> C', 'A --> C'), diagram.replace('B --> C', 'B -->|结束| C')]) {
      await mermaid.render('reset', diagram)
      const reference = latest
      await mermaid.render('changed', change)
      expect(latest).not.toBe(reference)
    }
  })
  it('长短标题交替时复用最近两次排版，第三种尺寸淘汰最久不用的一份', async () => {
    const render = (label: string) => mermaid.render('toggle', 'flowchart LR\nA[提交] --> B[' + label + ']')
    await render('审批')
    const small = latest
    await render('补齐发票<br/>重新审批')
    const large = latest
    expect(large).not.toBe(small)
    const { svg } = await render('通过')
    expect(svg).toContain('通过')
    expect(svg).not.toContain('审批')
    expect(latest).toBe(small)
    await render('财务复核<br/>确认账号<br/>完成打款')
    expect(latest).not.toBe(small)
    expect(latest).not.toBe(large)
    await render('补齐发票<br/>重新审批')
    expect(latest).toEqual(large)
    expect(latest).not.toBe(large)
  })
  it('两份排版合计超过限额时只留最新一份，单份超限不缓存', () => {
    const run = studioLayered(layered)
    const graph = (length: number): LayoutGraph => ({
      direction: 'TB', groups: [], spacing: { node: 24, rank: 60, edge: 10 },
      nodes: [{ id: 'a'.repeat(length), width: length, height: 40 }], edges: [],
    })
    const first = run(graph(65_000))
    const second = run(graph(66_000))
    expect(run(graph(66_000))).toBe(second)
    expect(run(graph(65_000))).not.toBe(first)
    expect(run(graph(130_000))).not.toBe(run(graph(130_000)))
  })
  it('只改编号时按声明顺序复用，每条边的路线与重新布局一致', () => {
    fc.assert(fc.property(
      fc.constantFrom('TB', 'BT', 'LR', 'RL'),
      fc.array(fc.tuple(fc.nat(6), fc.nat(6)), { minLength: 1, maxLength: 20 }),
      (direction, pairs) => {
        const build = (prefix: string): LayoutGraph => ({
          direction, groups: [], spacing: { node: 24, rank: 60, edge: 10 },
          nodes: Array.from({ length: 7 }, (_, i) => ({ id: prefix + i, width: 80 + i, height: 40 })),
          edges: pairs.map(([a, b], i) => ({ id: prefix + 'e' + i, source: prefix + a, target: prefix + b, minLen: 1 })),
        })
        const cached = studioLayered(layered)
        const before = cached(build('A'))
        const renamed = build('B')
        const next = cached(renamed)
        expect(next).toEqual(studioLayered(layered)(renamed))
        expect(next.nodes.get('B0')).toBe(before.nodes.get('A0'))
        expect(next.edges.get('Be0')).toBe(before.edges.get('Ae0'))
        expect(cached(renamed)).toBe(next)
      },
    ), { seed: 1457, numRuns: 64 })
  })

  it('重新编号后平行边、回边和节点颜色与独立渲染的 SVG 一致', async () => {
    const text = 'flowchart LR\nA[提交] -->|新建| B[复核]\nA -->|重提| B\nB -->|驳回| A\nstyle A fill:#ffe4e6'
    const renamed = text.replaceAll('A', 'step_one').replaceAll('B', 'step_two')
    await mermaid.render('first', text)
    const first = latest!
    const updated = await mermaid.render('next', renamed)
    expect(latest!.nodes.get('step_one')).toBe(first.nodes.get('A'))
    expect(latest!.nodes.has('A')).toBe(false)
    await mermaid.render('reset', 'flowchart TD\nX --> Y')
    await mermaid.render('reset2', 'flowchart LR\nX --> Y --> Z')
    expect(updated.svg).toBe((await mermaid.render('next', renamed)).svg)
  })

  it('改编号不能绕过重复 ID、缺少端点或分组校验', () => {
    const run = studioLayered(layered)
    const graph: LayoutGraph = {
      direction: 'TB', groups: [], spacing: { node: 24, rank: 60, edge: 10 },
      nodes: ['A', 'B'].map(id => ({ id, width: 80, height: 40 })),
      edges: ['ab', 'ab2'].map(id => ({ id, source: 'A', target: 'B', minLen: 1 })),
    }
    const before = run(graph)
    expect(() => run({ ...graph, edges: [graph.edges[0], graph.edges[0]] })).toThrow(/duplicate/)
    expect(() => run({ ...graph, nodes: [graph.nodes[1], graph.nodes[1]] })).toThrow(/duplicate/)
    expect(() => run({ ...graph, edges: graph.edges.map(e => ({ ...e, source: 'missing' })) })).toThrow()
    const grouped = { ...graph, groups: [{ id: 'G', padding: { top: 8, bottom: 8, left: 8, right: 8 } }],
      nodes: graph.nodes.map(n => ({ ...n, parent: 'G' })) }
    expect(run(grouped).nodes.get('A')).not.toBe(before.nodes.get('A'))
    expect(run(grouped)).toEqual(studioLayered(layered)(grouped))
  })
  it('多父节点汇合、回边和四个方向保留父节点的出边顺序', async () => {
    await fc.assert(fc.asyncProperty(
      fc.constantFrom('TD', 'BT', 'LR', 'RL'),
      fc.shuffledSubarray(['A', 'B', 'C'], { minLength: 3, maxLength: 3 }),
      fc.boolean(),
      async (direction, order, feedback) => {
        const source = [
          'flowchart ' + direction, 'P[父]', ...['C','A','B'].map(id => id + '[' + id + ']'),
          ...order.map(id => 'P --> ' + id), 'A --> D', 'C --> D', ...(feedback ? ['D --> P'] : []),
        ].join('\n')
        latest = undefined
        await mermaid.render('ordering', source)
        expect(latest).toBeDefined()
        const nodes = latest!.nodes
        const positions = order.map(id => nodes.get(id)![direction === 'LR' || direction === 'RL' ? 'y' : 'x'])
        expect(positions[0]).toBeLessThan(positions[1])
        expect(positions[1]).toBeLessThan(positions[2])
      },
    ), { seed: 4217, numRuns: 32 })
  })
})
