import assert from 'node:assert/strict'
import { studio } from './studio.mjs'

// Fixed observation window. Includes the cost of editing, saving and all
// thumbnails started in that time. TaskDuration counts main-thread work in
// the renderer, not elapsed wall-clock time or GPU / network consumption.
await studio(async ({ page, editor, node, ready }) => {
  const session = await page.context().newCDPSession(page)
  await session.send('Performance.enable')
  const read = async () =>
    (await session.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value
  for (const [count, n] of [
    [50, 4],
    [50, 15],
    [120, 6],
  ]) {
    const samples = []
    for (let i = 0; i < 3; i++) {
      const name = 'F' + n + 's' + i
      await editor.fill('flowchart TD\nReady' + name)
      await node('Ready' + name).waitFor()
      await ready()
      const block = (k) =>
        '~~~mermaid\nflowchart TD\n' +
        Array.from(
          { length: n },
          (_, j) => name + 'R' + k + ' --> ' + name + 'N' + k + '_' + j + '[步骤 ' + j + ']',
        ).join('\n') +
        '\n~~~'
      const source = Array.from({ length: count }, (_, k) => block(k)).join('\n')
      const start = await read()
      await editor.fill(source)
      await page.waitForTimeout(2500)
      const ms = ((await read()) - start) * 1000
      assert.equal(await page.locator('.thumbnail-card').count(), count)
      assert.equal(await node(name + 'R0').count(), 1)
      const visible = await page.locator('.thumbnail-card').evaluateAll((items) =>
        items
          .filter((el) => {
            const box = el.getBoundingClientRect()
            const list = el.closest('.thumbnail-list').getBoundingClientRect()
            return box.top < list.bottom && box.bottom > list.top
          })
          .map((el) => !!el.querySelector('img')?.naturalWidth),
      )
      assert.ok(visible.length >= 4 && visible.every(Boolean))
      samples.push([+ms.toFixed(2), await page.locator('.thumbnail-svg').count()])
    }
    console.log(count, n, 'tasks (ms) and rendered thumbnails', JSON.stringify(samples))
  }
})
