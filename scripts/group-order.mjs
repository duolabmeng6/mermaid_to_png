import { studio } from './studio.mjs'
import assert from 'node:assert/strict'
import * as fc from 'fast-check'

await studio(async ({ page, load, node, inline }) => {
  const branches = ['A', 'B', 'C']
  await fc.assert(fc.asyncProperty(
    fc.constantFrom('TD', 'BT', 'LR', 'RL'),
    fc.shuffledSubarray(branches, { minLength: 3 }),
    fc.integer({ min: 0, max: 2 }),
    async (dir, order, index) => {
      const source = [
        'flowchart ' + dir, 'subgraph Inputs', 'P', ...order, 'end',
        'subgraph Outputs', ...order.toReversed().map(id => id + 'out'), 'end',
        ...branches.map(id => 'P --> ' + id),
        ...branches.map(id => id + ' --> ' + id + 'out'),
        ...branches.map(id => id + 'out --> Finish'), 'P --> Finish',
      ]
      await load(source.join('\n'))
      async function verify() {
        const rows = await page.locator('.diagram').evaluate((diagram, horizontal) =>
          ['A', 'B', 'C'].map(id => {
            const path = diagram.querySelector('path[data-id="L_' + id + '_' + id + 'out_0"]')
            const samples = Array.from({ length: 41 }, (_, i) =>
              path.getPointAtLength(path.getTotalLength() * i / 40)[horizontal ? 'y' : 'x'])
            return [Math.min(...samples), Math.max(...samples)]
          }), dir === 'LR' || dir === 'RL')
        for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1][1] < rows[i][0], JSON.stringify(rows))
      }
      await verify()
      await node(branches[index]).click()
      await page.keyboard.press('Tab')
      await inline.waitFor()
      await verify()
      if (index !== 1) {
        await inline.press('Escape')
        await page.waitForFunction(() => document.activeElement?.classList.contains('is-node-editable'))
        return
      }
      // The next edit can begin before the pending canvas focus frame runs.
      await inline.evaluate(async input => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        await Promise.resolve()
        document.querySelector('.code-input').focus()
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      })
      assert.ok(await page.locator('.code-input').evaluate(el => el === document.activeElement))
    },
  ), { seed: 918, numRuns: 12, endOnFailure: true })
  console.log('Compound routes OK')
})
