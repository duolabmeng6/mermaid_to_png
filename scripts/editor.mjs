import assert from 'node:assert/strict'
import { studio } from './studio.mjs'

await studio(async ({ page, editor, node, ready, button, shot }) => {
  const state = () =>
    editor.evaluate((el) => [
      el.selectionStart,
      el.selectionEnd,
      el.selectionDirection,
      el.scrollTop,
      el.scrollLeft,
    ])
  const select = (start, end, direction = 'forward') =>
    editor.evaluate(
      (el, args) => {
        el.focus()
        el.setSelectionRange(...args)
      },
      [start, end, direction],
    )
  const verifyText = async (text) =>
    assert.ok((await editor.inputValue()) === text, 'Editor content changed unexpectedly')
  const gutter = async (count, top) => {
    const result = await editor.evaluate(async (area, top) => {
      if (top !== undefined) area.scrollTop = top
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const side = document.querySelector('.line-gutter')
      const numbers = side.textContent.split('\n').map(Number)
      const css = getComputedStyle(area)
      const line = parseFloat(css.lineHeight)
      const y = area.getBoundingClientRect().top + parseFloat(css.paddingTop) - area.scrollTop
      const box = side.firstElementChild.getBoundingClientRect()
      return {
        numbers,
        children: side.childElementCount,
        line,
        height: area.clientHeight,
        delta: box.top - y - (numbers[0] - 1) * line,
        lastGap: side.getBoundingClientRect().bottom - box.bottom,
        widthOK: side.firstElementChild.scrollWidth <= side.firstElementChild.clientWidth + 1,
        footer: document.querySelector('.editor-footer').innerText,
      }
    }, top)
    const { numbers, children, line, height, delta, lastGap, widthOK, footer } = result
    assert.ok(children <= Math.ceil(height / line) + 2, 'Gutter grew with document length')
    assert.ok(numbers.length <= Math.ceil(height / line) + 2 && numbers[0] >= 1)
    assert.ok(numbers.every((n, i) => n === numbers[0] + i && n <= count))
    assert.ok(
      widthOK && Math.abs(delta) <= 1 && (lastGap <= 0 || numbers.at(-1) === count),
      JSON.stringify(result),
    )
    assert.ok(footer.includes(count + ' 行'), footer)
    return numbers
  }
  const source = 'graph LR\nA --> B\nB --> C\nC --> D'
  await editor.fill(source)
  await node('D').waitFor()
  const end = source.indexOf('C --> D')
  await select(9, end, 'backward')
  const selected = await state()
  await page.keyboard.press('Tab')
  const indented = 'graph LR\n  A --> B\n  B --> C\nC --> D'
  await verifyText(indented)
  await page.keyboard.press('Control+z')
  await verifyText(source)
  assert.deepEqual(await state(), selected)
  await page.keyboard.press('Control+Shift+z')
  await verifyText(indented)
  await page.keyboard.press('Shift+Tab')
  await verifyText(source)
  await editor.click()
  await select(source.length, source.length)
  await page.keyboard.press('Tab')
  await page.keyboard.type('test')
  await page.keyboard.press('Backspace')
  await verifyText(source + '  tes')
  await page.keyboard.press('Control+z')
  await verifyText(source + '  test')
  await page.keyboard.press('Control+y')
  await verifyText(source + '  tes')
  for (const key of ['Tab', 'z', 'y']) {
    assert.ok(
      await editor.evaluate(
        (el, key) =>
          el.dispatchEvent(
            new KeyboardEvent('keydown', {
              key,
              isComposing: true,
              bubbles: true,
              cancelable: true,
              ctrlKey: key !== 'Tab',
            }),
          ),
        key,
      ),
    )
  }
  await verifyText(source + '  tes')
  await editor.fill('flowchart LR\n A[')
  await page.locator('.render-status.is-error').waitFor()
  await page.keyboard.insertText('完成]')
  await ready()
  await node('A').filter({ hasText: '完成' }).waitFor()
  await editor.fill('flowchart LR\n A[完成')
  const locate = page.locator('.stale-preview-notice button')
  await locate.waitFor()
  assert.ok(await locate.evaluate(el => el.offsetHeight >= 28 && el.scrollWidth <= el.clientWidth))
  await locate.click()
  assert.ok(await editor.evaluate(el => el === document.activeElement &&
    el.value.slice(el.selectionStart, el.selectionEnd) === ' A[完成'))
  assert.ok(await button('导出 SVG').isDisabled())
  await editor.fill('---\nconfig:\n  layout: dagre\n---\nmindmap\n  根\n    甲\n    乙\n    丙')
  await node('node_3').filter({ hasText: '丙' }).waitFor()
  await ready()
  const prefix = '# 压力测试\n~~~mermaid\nflowchart TD\n X --> Y\n~~~\n'
  const large = prefix + Array.from({ length: 49995 }, (_, i) => 'L' + (i + 6) + ' 示例').join('\n')
  await editor.fill('')
  const gutterWidth = () => page.locator('.line-gutter').evaluate(el => el.getBoundingClientRect().width)
  const initialWidth = await gutterWidth()
  await page.keyboard.insertText(large)
  await node('Y').waitFor()
  await verifyText(large)
  assert.equal((await gutter(50000)).at(-1), 50000, 'Caret did not follow the inserted text')
  assert.equal(await gutterWidth(), initialWidth, 'Resizing the gutter forces a second layout of the entire document')
  await shot('editor-bottom')
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height })
    assert.equal((await gutter(50000, 0))[0], 1)
    for (const top of [13, 33333, 491237, 759604]) await gutter(50000, top)
    assert.equal((await gutter(50000, 2000000)).at(-1), 50000)
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.keyboard.press('Control+z')
  await verifyText('')
  await gutter(1)
  assert.equal(await gutterWidth(), initialWidth)
  await page.keyboard.press('Control+y')
  await verifyText(large)
  await gutter(50000)
  const text = prefix + 'X'.repeat(240) + '\n' + '说明\n'.repeat(120)
  await editor.fill(text)
  await select(prefix.length + 80, prefix.length + 85, 'backward')
  await editor.evaluate((el) => {
    el.scrollTop = 97
    el.scrollLeft = 450
  })
  const saved = await state()
  await button('收起源码面板').click()
  await button('展开源码面板').click()
  await gutter(127)
  assert.deepEqual(await state(), saved)
  const chunk = '中文输入\n'.repeat(80)
  await editor.focus()
  await page.keyboard.insertText(chunk)
  await verifyText(text.slice(0, saved[0]) + chunk + text.slice(saved[1]))
  await page.keyboard.press('Control+z')
  await verifyText(text)
  assert.deepEqual(await state(), saved)
  await button('清空').click()
  // Confirming a clear first commits the revision under the library lock.
  // Hold it past the next paint to exercise the asynchronous path reliably.
  const held = await page.evaluate(async () => {
    if (!navigator.locks) return false
    await new Promise(resolve => {
      navigator.locks.request('mermaid-image-studio:documents:v1', () => new Promise(release => {
        window.releaseClear = release
        resolve()
      }))
    })
    return true
  })
  await button('确认清空').click()
  if (held) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await verifyText(text)
    assert.ok(await button('确认清空').isDisabled())
    await page.evaluate(() => window.releaseClear())
  }
  await page.locator('.source-dialog[open]').waitFor({ state: 'hidden' })
  await verifyText('')
  await gutter(1)
  await button('撤销上一步操作').click()
  await verifyText(text)
  // Jump through a long prefix, then change offsets without changing line count.
  for (const label of ['发起', '再次提交申请']) {
    const before = '说明\r\n'.repeat(5000) + '~~~mermaid\r\nflowchart TD\r\n  A[' + label + '] --> B\r\n'
    await editor.fill(before + '    B --> C[财务]\r\n~~~')
    await node('A').filter({ hasText: label }).waitFor()
    await ready()
    for (const [id, line] of [['C', 'B --> C[财务]'], ['A', 'A[' + label + '] --> B']]) {
      await node(id).click()
      const selected = await editor.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))
      assert.equal(selected, line)
      assert.ok((await gutter(5005)).includes(5004))
    }
  }
  // Changing the selection between visible lines must not recenter the editor.
  await editor.fill('说明\n'.repeat(55) + '~~~mermaid\nflowchart TD\nA[收件]\nB[分拣]\nC[签收]\nA --> B --> C\n~~~\n' + '附录\n'.repeat(60))
  await node('A').filter({ hasText: '收件' }).click()
  const top = await editor.evaluate(el => el.scrollTop)
  assert.ok(top > 0)
  for (const id of ['B', 'C']) {
    await node(id).click()
    assert.equal(await editor.evaluate(el => el.scrollTop), top)
    assert.ok(await node(id).evaluate(el => el === document.activeElement))
  }
  await page.locator('.diagram').evaluate(el => {
    for (const id of ['B', 'C', 'A']) el.querySelector('g.is-node-editable[data-id="' + id + '"]').dispatchEvent(
      new MouseEvent('click', { bubbles: true, button: 0 }))
  })
  assert.ok(await node('A').evaluate(el => el === document.activeElement))
  assert.equal(await editor.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), 'A[收件]')
  await shot('source-selection')
  console.log('Source editing, multiline Tab, large input, undo/redo and line numbers OK')
})
