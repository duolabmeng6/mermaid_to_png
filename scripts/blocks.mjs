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
