import assert from 'node:assert/strict'
import { studio } from './studio.mjs'

// Compare production builds at the same viewport. Measure from key dispatch
// through Vue's patch and a layout read, excluding screen paint and initial load.
await studio(async ({ page, load, button, editor }) => {
  page.setDefaultTimeout(30000)
  const count = 250
  const node = i => 'N' + i + '[第 ' + i + ' 步]'
  for (const direction of ['TD', 'LR']) {
    const source = ['flowchart ' + direction, node(0),
      ...Array.from({ length: count }, (_, i) => 'N' + i + ' --> ' + node(i + 1))].join('\n  ')
    await load(source)
    const dialog = page.getByRole('dialog', { name: '流程演练', exact: true })
    await button('流程演练').click()
    await dialog.locator('g.node[data-mark="current"]').waitFor()
    const result = await dialog.evaluate(async (root, count) => {
      const stage = root.querySelector('.stage')
      const times = []
      let writes = 0
      const observer = new MutationObserver(records => { writes += records.length })
      observer.observe(stage, { attributes: true, subtree: true, attributeFilter: ['data-mark'] })
      for (let i = 1; i <= count; i++) {
        await new Promise(requestAnimationFrame)
        const start = performance.now()
        root.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }))
        await Promise.resolve()
        const active = stage.querySelector('g.node[data-mark="current"]')
        const rect = active.getBoundingClientRect()
        const view = stage.getBoundingClientRect()
        times.push(performance.now() - start)
        if (active.dataset.id !== 'N' + i || rect.right < view.left || rect.left > view.right ||
            rect.bottom < view.top || rect.top > view.bottom) throw new Error('Wrong or hidden node at ' + i)
      }
      writes += observer.takeRecords().length
      observer.disconnect()
      times.sort((a, b) => a - b)
      const ms = p => +times[Math.ceil(count * p) - 1].toFixed(2)
      return { writes, medianMs: ms(.5), p95Ms: ms(.95) }
    }, count)
    console.log(direction, count + 1, 'nodes', JSON.stringify(result))
    await dialog.getByRole('button', { name: '返回画布' }).click()
    assert.equal(await editor.inputValue(), source)
  }
})
