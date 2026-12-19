import { pick } from './picker.mjs'
import assert from 'node:assert/strict'
import { studio } from './studio.mjs'

await studio(async ({ page, load, ready, node, inline }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  const frame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const center = id => node(id).evaluate(el => {
    const r = el.getBoundingClientRect()
    return [r.left + r.width / 2, r.top + r.height / 2]
  })
  for (const [source, id] of [
    ['flowchart TD\nP --> A', 'A'],
    ['flowchart LR\nP --> A', 'A'],
    ['mindmap\n  root\n    A\n    B', 'node_0'],
  ]) {
    await load(source)
    if (id === 'node_0') {
      await pick(page.getByLabel('脑图布局', { exact: true }), 'radial')
      await ready()
    }
    await node(id).click()
    await frame()
    const before = await center(id)
    await page.keyboard.press('Tab')
    await inline.waitFor()
    await frame()
    const after = await center(id)
    assert.ok(before.every((x, i) => Math.abs(x - after[i]) < 1), JSON.stringify({ source, before, after }))
    await inline.press('Escape')
  }
  console.log('Insertion anchors OK')
})
