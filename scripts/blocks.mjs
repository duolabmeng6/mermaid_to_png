import { saveSample } from './save-sample.mjs'
import assert from 'node:assert/strict'
import * as fc from 'fast-check'
import { readFile } from 'node:fs/promises'
import { studio } from './studio.mjs'

const block = (label = '乙') =>
  '### 共用标题\n~~~mermaid\nflowchart TD\nP[父] --> A[甲]\nP --> B[' + label + ']\nP --> C[丙]\n~~~\n'
const mindmap = '---\nconfig:\n  layout: dagre\n---\nmindmap\n  父\n    甲\n    乙\n    丙'
const same = block().repeat(3)
const frames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))

await studio(async ({ page, editor, node, inline, nodes, button, ready, load, shot }) => {
  const currentAction = async (name) => {
    await button('管理文档').click()
    const row = page.locator('tr[aria-current=true]')
    await row.getByRole('button', { name: '更多操作', exact: true }).click()
    await row.getByRole('button', { name, exact: true }).click()
    if (name === '导出') await button('关闭文档管理').click()
  }
  const cards = page.locator('.thumbnail-card')
  const pick = (index) => cards.nth(index).click()
  const active = () =>
    cards.evaluateAll((items) => items.findIndex((item) => item.getAttribute('aria-current') === 'true'))
  const focused = (selector) => selector.evaluate((el) => document.activeElement === el)
  const undo = button('撤销上一步操作')
  const redo = button('重做上一步操作')
  await load(same)
  await page.locator('.thumbnail-svg').nth(2).waitFor()
  // A cached block should replace the SVG in one update. The previous
  // canvas must not be torn down, even for visually identical graphs.
  const cachedSwap = await cards.nth(1).evaluate(async button => {
    const surface = document.querySelector('.diagram')
    const oldId = surface.querySelector('svg').id
    button.click()
    await Promise.resolve()
    return { sameSurface: document.querySelector('.diagram') === surface,
      freshId: !!surface.querySelector('svg') && oldId !== surface.querySelector('svg').id }
  })
  assert.deepEqual(cachedSwap, { sameSurface: true, freshId: true })
  await pick(0)
  await fc.assert(
    fc.asyncProperty(
      fc.nat(2),
      fc.integer({ min: 1, max: 2 }),
      fc.nat(9999),
      fc.boolean(),
      async (from, offset, id, keyboard) => {
        const to = (from + offset) % 3
        const text = '只改图' + (from + 1) + '编号' + id
        await pick(from)
        await node('B').click()
        await pick(to)
        assert.equal(await nodes.and(page.locator('[aria-pressed="true"]')).count(), 0)
        await pick(from)
        await node('B').dblclick()
        await inline.fill(text)
        if (keyboard) await cards.nth(to).press('Enter')
        else await pick(to)
        await ready()
        await page.evaluate(frames)
        assert.equal(await active(), to)
        assert.equal(await focused(cards.nth(to)), true)
        assert.equal(await inline.count(), 0)
        assert.equal(await node('B').textContent(), '乙')
        const expected = block().repeat(from) + block('"' + text + '"') + block().repeat(2 - from)
        assert.equal(await editor.inputValue(), expected)
        await undo.click()
        assert.equal(await editor.inputValue(), same)
        await redo.click()
        assert.equal(await editor.inputValue(), expected)
        await undo.click()
        assert.equal(await editor.inputValue(), same)
      },
    ),
    { numRuns: 9, seed: 51412, endOnFailure: true },
  )
  const blocks = ['第一', '第二', '第三', '第四'].map(block)
  await editor.fill(blocks.slice(1).join(''))
  await pick(1)
  for (const [list, index] of [
    [blocks, 2],
    [blocks.toReversed(), 1],
    [blocks.slice(2), 0],
  ]) {
    await editor.fill(list.join(''))
    await ready()
    assert.equal(await active(), index)
    assert.equal(await node('B').textContent(), '第三')
    assert.ok(await focused(editor))
  }
  await shot('multiple-diagrams')
  // Switch before the first repaint, even when both charts started out identical.
  for (const [source, id] of [
    [block(), 'B'],
    ['~~~mermaid\n' + mindmap + '\n~~~\n', 'node_2'],
  ]) {
    await load(source.repeat(2))
    await pick(0)
    await ready()
    await node(id).focus()
    await page.evaluate(() => {
      document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
      )
      const target = document.querySelectorAll('.thumbnail-card')[1]
      target.focus()
      target.click()
    })
    await ready()
    await page.evaluate(frames)
    assert.equal(await active(), 1)
    assert.ok(await focused(cards.nth(1)))
    assert.equal(await inline.count(), 0)
    assert.equal(await nodes.count(), 4)
    assert.equal(await editor.inputValue(), source.repeat(2))
    await pick(0)
    await ready()
    assert.equal(await nodes.count(), 4)
    assert.equal(await inline.count(), 0)
    await node(id).press('Tab')
    await inline.fill('已确认')
    await inline.press('Enter')
    await ready()
    assert.equal(await nodes.count(), 5)
    assert.ok((await editor.inputValue()).endsWith(source))
    await undo.click()
    await ready()
    assert.equal(await editor.inputValue(), source.repeat(2))
  }
  // Leave the canvas immediately, without changing the selected diagram.
  await load(block())
  await node('B').focus()
  await page.evaluate(() => {
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    const area = document.querySelector('.code-input')
    area.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    area.focus()
  })
  await page.evaluate(frames)
  await ready()
  assert.equal(await inline.count(), 0)
  assert.equal(await nodes.count(), 4)
  assert.equal(await editor.inputValue(), block())
  assert.ok(await focused(editor))
  await node('B').dblclick()
  await inline.fill('导出已保存')
  const [file] = await Promise.all([page.waitForEvent('download'), currentAction('导出')])
  const document = JSON.parse(await readFile(await file.path(), 'utf8'))
  assert.equal(document.code, block('"导出已保存"'))
  await ready()
  await node('B').dblclick()
  await inline.fill('副本已保存')
  await currentAction('复制')
  await page.locator('.manager').waitFor({ state: 'hidden' })
  await ready()
  assert.equal(await editor.inputValue(), block('"副本已保存"'))
  assert.ok(await undo.isDisabled())
  await node('B').dblclick()
  await inline.fill('仅在副本')
  await inline.press('Enter')
  await ready()
  await button('选择文档').click()
  await page.locator('.document-picker [role=option][aria-selected=false]').click()
  await node('B').filter({ hasText: '副本已保存' }).waitFor()
  assert.equal(await editor.inputValue(), block('"副本已保存"'))
  // Inspect the original separators from a download because textareas always report LF.
  const mixed =
    '# 一\r\n~~~mermaid\rflowchart TD\n父 --> 甲\r\n父 --> 乙\r父 --> 丙\n~~~\n# 二\r~~~mermaid\r\ngraph LR\rA --> B\n~~~'
  const payload = { ...document, title: '混合换行', code: mixed }
  await page
    .locator('.document-bar > input[type=file]')
    .setInputFiles({
      name: 'mixed.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...payload, code: mixed })),
    })
  await node('乙').waitFor()
  const exportedCode = async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), currentAction('导出')])
    return JSON.parse(await readFile(await download.path(), 'utf8')).code
  }
  await editor.evaluate((el) => {
    el.focus()
    el.setSelectionRange(3, 3)
  })
  await page.keyboard.insertText('字')
  assert.equal(await exportedCode(), mixed.replace('一', '一字'))
  await undo.click()
  await node('乙').press('Tab')
  await inline.waitFor()
  await inline.press('Escape')
  await ready()
  assert.equal(await exportedCode(), mixed)
  await node('乙').press('Tab')
  await inline.press('Enter')
  await ready()
  assert.equal(await exportedCode(), mixed.replace('父 --> 乙', '父 --> 乙\r乙 --> newNode1["新节点"]'))
  await undo.click()
  assert.equal(await exportedCode(), mixed)
  console.log('Mixed line endings in imported and exported files OK')
  console.log(
    'Duplicate blocks, click/Enter, undo/redo, reordering, Tab while switching, export and duplicate OK',
  )
})

await studio(async ({ page, editor, node, inline, button, ready, shot }) => {
  await saveSample(page)
  const name = '信息部操作手册'
  await button('新建文档').click()
  await page.locator('dialog[open] input').first().fill(name)
  await button('创建并打开').click()
  await page.locator('.code-input:focus').waitFor()
  const source = ['汇总', '业务确认', '交接设备', '开通系统', '归还设备', '对外通知'].map((title, i) =>
    '# ' + title + '\n~~~mermaid\nflowchart LR\nA[步骤 ' + (i + 1) + '] --> B[待审核]\n~~~').join('\n')
  await editor.fill(source)
  await ready()
  const charts = page.locator('.thumbnail-card')
  const change = async title => {
    await button('选择文档').click()
    await page.getByRole('option', { name: title }).first().click()
    await ready()
  }
  await charts.nth(5).click()
  await node('A').filter({ hasText: '步骤 6' }).waitFor()
  await node('B').dblclick()
  await inline.fill('签字')
  await inline.press('Enter')
  await node('B').filter({ hasText: '签字' }).waitFor()
  await editor.press('Control+End')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('End')
  const caret = () => editor.evaluate(el => [el.selectionStart, el.selectionEnd, el.scrollTop])
  const position = await caret()
  assert.ok(position[2] > 0)
  await change('我的图表')
  const undo = button('撤销上一步操作')
  assert.equal(await undo.isEnabled(), false)
  await change(name)
  await node('B').filter({ hasText: '签字' }).waitFor()
  assert.deepEqual(await caret(), position)
  assert.equal(await charts.nth(5).getAttribute('aria-current'), 'true')
  await undo.click()
  await node('B').filter({ hasText: '待审核' }).waitFor()
  await change('我的图表')
  await change(name)
  await button('重做上一步操作').click()
  await node('B').filter({ hasText: '签字' }).waitFor()
  // Even when another thumbnail was selected, editing block 6 targets block 6.
  await charts.first().click()
  await node('A').filter({ hasText: '步骤 1' }).waitFor()
  await editor.press('Control+End')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('End')
  await page.keyboard.insertText(' --> C[发送邮件]')
  await node('C').filter({ hasText: '发送邮件' }).waitFor()
  assert.equal(await charts.nth(5).getAttribute('aria-current'), 'true')
  const last = await charts.nth(5).boundingBox()
  assert.ok(last.y + last.height <= page.viewportSize().height)
  await shot('session-chart-6')
  const [file] = await Promise.all([page.waitForEvent('download'), button('导出 SVG').click()])
  assert.equal(file.suggestedFilename(), name + '-06-对外通知.svg')
  assert.match(await readFile(await file.path(), 'utf8'), /发送邮件/)
  console.log('Document switch, caret, undo/redo and correct diagram download OK')
})
