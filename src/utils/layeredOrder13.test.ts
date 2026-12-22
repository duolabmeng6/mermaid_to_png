import { beforeAll, describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import mermaid from 'mermaid'
import { layered, type LayoutModel } from '@mermaid-js/core/layout'

let latest: LayoutModel | undefined
beforeAll(() => {
  mermaid.registerLayoutLoaders([{ name: 'studio-test-order', loader: async () => (graph, context) => {
    const input = { ...graph, __studioKeepSiblingOrder: true }
    latest = layered(input, context)
    return latest
  } }])
  mermaid.initialize({ startOnLoad: false, layout: 'studio-test-order' })
})

describe('Mermaid 13 流程图兄弟顺序', () => {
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
