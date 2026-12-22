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
        const result = await page.locator('.diagram').evaluate((diagram, horizontal) => {
          const groups = ['', 'out'].map(suffix => ['A', 'B', 'C'].map(id => {
            const r = diagram.querySelector('g.is-node-editable[data-id="' + id + suffix + '"]').getBoundingClientRect()
            return horizontal ? r.y + r.height / 2 : r.x + r.width / 2
          }))
          const segments = ['A', 'B', 'C'].map(id => {
            const path = diagram.querySelector('path[data-id="L_' + id + '_' + id + 'out_0"]')
            const length = path.getTotalLength(), count = Math.max(1, Math.ceil(length / 2)), matrix = path.getCTM()
            const points = Array.from({length: count + 1}, (_, i) => path.getPointAtLength(length * i / count).matrixTransform(matrix))
            return points.slice(1).map((p, i) => [points[i], p])
          })
          let crossing = false
          for (let i=0; i<segments.length; i++) for (let j=0; j<i; j++)
            for (const [a,b] of segments[i]) for (const [c,d] of segments[j]) {
              const dx=b.x-a.x, dy=b.y-a.y, ex=d.x-c.x, ey=d.y-c.y, det=dx*ey-dy*ex
              if (Math.abs(det)<1e-6) {
                if (Math.abs((c.x-a.x)*dy-(c.y-a.y)*dx)<1e-5 && dx*dx+dy*dy>1e-8) {
                  const t0=((c.x-a.x)*dx+(c.y-a.y)*dy)/(dx*dx+dy*dy)
                  const t1=((d.x-a.x)*dx+(d.y-a.y)*dy)/(dx*dx+dy*dy)
                  if (Math.min(1,Math.max(t0,t1))-Math.max(0,Math.min(t0,t1))>1e-3) crossing=true
                }
                continue
              }
              const t=((c.x-a.x)*ey-(c.y-a.y)*ex)/det, u=((c.x-a.x)*dy-(c.y-a.y)*dx)/det
              if (t>=0 && t<=1 && u>=0 && u<=1) crossing=true
            }
          return {groups,crossing}
        }, dir === 'LR' || dir === 'RL')
        for (const row of result.groups) for (let i = 1; i < row.length; i++) assert.ok(row[i-1] < row[i], JSON.stringify(result))
        assert.equal(result.crossing, false, JSON.stringify(result))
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
