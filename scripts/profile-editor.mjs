import assert from 'node:assert/strict'
import { launch } from './launch.mjs'
const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.setDefaultTimeout(15000)
  await page.goto(process.env.STUDIO_URL || 'http://localhost:5173')
  await page.locator('.is-node-editable').first().waitFor()
  const report = await page.evaluate(async () => {
    const area = document.querySelector('.code-input')
    const footer = document.querySelector('.editor-footer')
    const frame = () => new Promise(requestAnimationFrame)
    const set = async (source) => {
      const start = performance.now()
      area.value = source
      area.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }))
      await Promise.resolve()
      // Include forced layout. Keep the text in both versions, even when the
      // implementation changes the gutter from all lines to visible lines.
      const height = area.scrollHeight
      if (!footer.textContent.includes(source.split('\n').length + ' 行') || !height)
        throw Error('missing lines')
      const result = performance.now() - start
      await frame()
      return result
    }
    const output = {}
    const rendered = '# 测试\n~~~mermaid\nflowchart TD\n X --> Y\n~~~\n'
    await set(rendered)
    await frame()
    for (const lines of [5000, 50000]) {
      const source = rendered + '文本\n'.repeat(lines - 6)
      const paste = [],
        clear = [],
        edit = []
      for (let i = 0; i < 5; i++) {
        paste.push(await set(source))
        edit.push(await set(source + 'x'))
        clear.push(await set(rendered))
      }
      output[lines] = { paste, edit, clear }
    }
    return output
  })
  for (const [count, operations] of Object.entries(report))
    for (const [name, times] of Object.entries(operations)) {
      assert.ok(times.every((ms) => Number.isFinite(ms) && ms >= 0))
      console.log(
        count,
        name,
        times.toSorted((a, b) => a - b)[2].toFixed(2),
        times.map((ms) => +ms.toFixed(2)),
      )
    }
  const editor = page.locator('.code-input')
  // The Chrome input method sends insertText without touching the system clipboard.
  const times = []
  const doc = '# 测试\n~~~mermaid\nflowchart TD\n A --> B\n~~~\n' + '文本\n'.repeat(4994)
  for (let i = 0; i < 3; i++) {
    await editor.fill('')
    const start = performance.now()
    await page.keyboard.insertText(doc)
    times.push(performance.now() - start)
    assert.equal((await editor.inputValue()) === doc, true)
    await editor.press('Control+z')
    assert.equal(await editor.inputValue(), '')
  }
  console.log(
    '5000 Chrome insertText',
    times.toSorted((a, b) => a - b)[1].toFixed(2),
    times.map((ms) => +ms.toFixed(2)),
  )
  const nodes = page.locator('.is-node-editable')
  const size = 250
  await editor.fill('flowchart TD\n' + Array.from({ length: size }, (_, i) => 'Root --> N' + i).join('\n'))
  await nodes.nth(size).waitFor()
  const selection = await nodes.evaluateAll((elements) => {
    const times = []
    for (let i = 0; i < 7; i++) {
      const start = performance.now()
      for (let j = 0; j < 100; j++)
        elements[j].dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }))
      times.push(performance.now() - start)
      if (
        document.querySelectorAll('.is-node-selected').length !== 1 ||
        !elements[99].classList.contains('is-node-selected')
      )
        throw Error('Selection mismatch')
    }
    return times
  })
  console.log(
    '251 nodes, 100 selections',
    selection.toSorted((a, b) => a - b)[3].toFixed(2),
    selection.map((ms) => +ms.toFixed(2)),
  )
  // Measure the independent visible updates as well as the event burst above.
  // Resolve Vue's update and force toolbar layout between selections.
  const placements = await nodes.evaluateAll(async elements => {
    const times = []
    for (let i = 0; i < 21; i++) {
      const node = elements[i * 11]
      await new Promise(requestAnimationFrame)
      const start = performance.now()
      node.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }))
      await Promise.resolve()
      const rect = document.querySelector('.node-quick')?.getBoundingClientRect()
      times.push(performance.now() - start)
      if (!rect?.width || !node.classList.contains('is-node-selected')) throw Error('Missing node toolbar')
    }
    return times
  })
  console.log('251 nodes, select and place', placements.toSorted((a, b) => a - b)[10].toFixed(2),
    placements.map(ms => +ms.toFixed(2)))
} finally {
  await browser.close()
}
