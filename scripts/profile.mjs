import { launch } from './launch.mjs'
import assert from 'node:assert/strict'

// Optional physical press. Include its entire duration instead of timing
// only the work left after mouse-up. Preserve the historical click metrics.
const hold = process.argv.includes('--hold')
const exportEvent = hold ? 'pointerdown' : 'click'
const clickExport = control => hold ? control.click({ delay: 70 }) : control.click()
const browser = await launch()
const url = process.env.STUDIO_URL || 'http://localhost:5173'
const median = (samples) => {
  const sorted = samples.toSorted((a, b) => a - b)
  return (sorted[Math.floor((samples.length - 1) / 2)] + sorted[Math.floor(samples.length / 2)]) / 2
}
const samples = {}
const record = (name, value) => (samples[name] ??= []).push(Math.round(value * 100) / 100)
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    window.firstDiagram = new Promise(resolve => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector('.diagram .is-node-editable')) return
        observer.disconnect()
        // Capture the same first-editable boundary before inspecting resources.
        const firstDiagram = performance.now()
        const js = performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname.endsWith('.js'))
        resolve({
          firstDiagram, jsFiles: js.length,
          jsDecodedBytes: js.reduce((n, entry) => n + entry.decodedBodySize, 0),
          jsEncodedBytes: js.reduce((n, entry) => n + entry.encodedBodySize, 0),
        })
      })
      observer.observe(document, { childList: true, attributes: true, subtree: true })
    })
    // Measure from the actual click/input, excluding Playwright's actionability wait.
    window.measureUI = (trigger, selector, expected, event = 'click') => {
      window.measured = new Promise((resolve, reject) => {
        const listener = (e) => {
          if (!e.target.closest(trigger)) return
          document.removeEventListener(event, listener, true)
          const start = performance.now()
          const timeout = setTimeout(() => {
            observer.disconnect()
            reject(Error(selector))
          }, 15000)
          const observer = new MutationObserver(() => {
            const target = document.querySelector(selector)
            if (!target || !target.textContent.includes(expected)) return
            if (!document.querySelector('.render-status.is-valid')) return
            clearTimeout(timeout)
            observer.disconnect()
            const ready = performance.now() - start
            requestAnimationFrame(() => resolve([ready, performance.now() - start]))
          })
          observer.observe(document.body, {
            attributes: true,
            childList: true,
            subtree: true,
            characterData: true,
          })
        }
        document.addEventListener(event, listener, true)
      })
    }
  })
  const timers = async (name, trigger, selector, expected, action, event = 'click') => {
    await page.evaluate((args) => window.measureUI(...args), [trigger, selector, expected, event])
    await action()
    const [dom, frame] = await page.evaluate(() => window.measured)
    record(name + 'DOM', dom)
    record(name + 'RAF', frame)
  }
  await page.goto(url)
  await page.locator('.diagram .is-node-editable').first().waitFor()
  for (const [name, value] of Object.entries(await page.evaluate(() => window.firstDiagram))) record(name, value)
  const editor = page.locator('.code-input')
  const block = (letter, n) =>
    '~~~mermaid\nflowchart TD\n' +
    Array.from(
      { length: n },
      (_, i) => letter + 'root --> ' + letter + i + '[' + letter + 'node' + i + ']',
    ).join('\n') +
    '\n~~~'
  const feedback = await editor.inputValue()
  const batch = Array.from({ length: 8 }, (_, i) => block('D' + i, 4)).join('\n')
  const cards = page.locator('.thumbnail-card')
  for (const n of [4, 40]) {
    await editor.fill([block('A', n), block('B', n)].join('\n'))
    await page.locator('.thumbnail-svg').nth(1).waitFor()
    await page.locator('.diagram .is-node-editable[data-id="Aroot"]').waitFor()
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 2
      await timers(
        'switch' + n,
        '.thumbnail-card',
        '.diagram .is-node-editable[data-id="' + (j ? 'B' : 'A') + 'root"]',
        '',
        () => cards.nth(j).click(),
      )
    }
  }
  for (let i = 0; i < 6; i++) {
    const key = 'Typed' + i
    await timers(
      'paste',
      '.code-input',
      '.diagram .is-node-editable[data-id="' + key + 'root"]',
      '',
      () => editor.fill(block(key, 6)),
      'input',
    )
  }
  const png = page.getByRole('button', { name: '导出 PNG', exact: true })
  for (let i = 0; i < 6; i++) {
    await timers(
      (hold ? 'hold-' : '') + (i === 0 ? 'openPNG' : 'reopenPNG'),
      '.png-check-button',
      '.png-preview-actions a[download]',
      '',
      () => clickExport(png),
      exportEvent,
    )
    await page.locator('.png-preview-dialog img').evaluate((img) => img.decode())
    await page.keyboard.press('Escape')
    await page.locator('.png-preview-dialog').waitFor({ state: 'hidden' })
  }
  await editor.fill(batch)
  await page.locator('.thumbnail-svg').nth(7).waitFor()
  const zipButton = page.getByRole('button', { name: '全部 ZIP', exact: true })
  for (let i = 0; i < 4; i++) {
    await zipButton.evaluate((el, event) =>
      el.addEventListener(
        event,
        () => {
          window.start = performance.now()
        },
        { capture: true, once: true },
      ), exportEvent,
    )
    const [file] = await Promise.all([page.waitForEvent('download'), clickExport(zipButton)])
    await file.path()
    const wait = await page.evaluate(() => performance.now() - window.start)
    record((hold ? 'hold-' : '') + (i === 0 ? 'zip8' : 'repeatZip8'), wait)
  }
  // Each call edits an uncached source, as in an interactive Tab session.
  // Measure through creation of the inline editor and the next frame callback.
  for (let i = 0; i < 7; i++) {
    const id = 'Branch' + i
    const source = feedback.replace(
      'D --> B',
      'B --> ' + id + '[新节点]\n    B --> Other[新节点]\n    D --> B',
    )
    await editor.fill(source)
    const target = '.diagram .is-node-editable[data-id="' + id + '"]'
    await page.locator(target).click()
    await timers('tabBranch', target, '.inline-node-editor', '', () => page.keyboard.press('Tab'), 'keydown')
    assert.equal(await editor.inputValue(), source)
    await page.locator('.diagram .is-node-editable[data-id="newNode1"]').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.inline-node-editor').waitFor({ state: 'hidden' })
  }
  for (let i = 0; i < 5; i++) {
    const id = 'Root' + i
    const graph = 'flowchart LR\n' + Array.from({ length: 100 }, (_, j) =>
      id + ' -->|edge| N' + j + '[Node ' + j + ']').join('\n')
    await timers('large', '.code-input', '.diagram .is-node-editable[data-id="' + id + '"]',
      '', () => editor.fill(graph), 'input')
    assert.equal(await page.locator('.edge-hit-area').count(), 100)
  }
  // A one-character edit committed on the canvas must not wait for
  // additional keystrokes in the source editor. Each label is uncached.
  const target = '.diagram .is-node-editable[data-id="Review"]'
  const inline = page.locator('.inline-node-editor')
  await editor.fill('flowchart TD\nReview["审核0"] --> Done[归档]')
  for (let i = 1; i <= 7; i++) {
    const text = '审核' + i
    await page.locator(target).dblclick()
    await inline.fill(text)
    await timers('rename', '.inline-node-editor', target, text, () => inline.press('Enter'), 'keydown')
    assert.ok((await editor.inputValue()).includes(text))
  }
  assert.deepEqual(errors, [])
  for (const [name, timings] of Object.entries(samples))
    console.log(name, median(timings), JSON.stringify(timings))
} finally {
  await browser.close()
}
