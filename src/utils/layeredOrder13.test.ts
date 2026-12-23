import { beforeAll, describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import mermaid from 'mermaid'
import { studioLayered } from './layeredLayout'
import { layered, type LayoutModel } from '@mermaid-js/core/layout'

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
