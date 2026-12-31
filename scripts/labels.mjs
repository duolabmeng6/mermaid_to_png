import { studio } from './studio.mjs'
import assert from 'node:assert/strict'
import * as fc from 'fast-check'
import { readFile } from 'node:fs/promises'

await studio(async ({ page, load, node, nodes, editor, inline, ready, exportSvg }) => {
  const expense = 'flowchart TD\nA[主管审核] -->|同意报销| B[财务打款]'
  await load(expense)
  const edgeLabel = page.locator('.diagram g.is-edge-label-editable')
  const editLabel = page.getByLabel('连接线文字', { exact: true })
  async function enterOn(action) {
    await edgeLabel.dblclick()
    await editLabel.waitFor()
    assert.equal(await editLabel.evaluate(el => el === document.activeElement), true)
    await page.keyboard.insertText('请不要保存这段')
    const button = page.locator('.edge-inline-editor').getByRole('button', { name: action, exact: true })
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab')
      if (await button.evaluate(el => el === document.activeElement)) break
    }
    assert.equal(await button.evaluate(el => el === document.activeElement), true)
    await page.keyboard.press('Enter')
    await editLabel.waitFor({ state: 'hidden' })
  }
  await enterOn('取消')
  assert.equal(await editor.inputValue(), expense)
  assert.equal(await edgeLabel.evaluate(el => el === document.activeElement), true)
  await enterOn('驳回')
  await edgeLabel.filter({ hasText: '驳回' }).waitFor()
  await page.locator('.diagram g.is-edge-label-editable:focus').waitFor()
  assert.doesNotMatch(await editor.inputValue(), /请不要保存/)
  await page.keyboard.press('Enter')
  await editLabel.waitFor()
  assert.equal(await editLabel.inputValue(), '驳回')
  await page.keyboard.press('Escape')
  await editLabel.waitFor({ state: 'hidden' })
  await page.keyboard.press('Control+z')
  await edgeLabel.filter({ hasText: '同意报销' }).waitFor()
  assert.equal(await editor.inputValue(), expense)
  // Check scheduling, not a wall-clock threshold on a busy CI machine.
  const first = 'flowchart TD\nA["审核0"] --> B'
  await load(first)
  await page.evaluate(() => {
    window.typingDelays = []
    window.originalTimeout = window.setTimeout
    window.setTimeout = (fn, delay, ...args) => {
      if (delay === 46 || delay === 100) window.typingDelays.push(delay)
      return window.originalTimeout(fn, delay, ...args)
    }
  })
  await node('A').dblclick()
  await inline.fill('审核1')
  await inline.press('Enter')
  await node('A').filter({ hasText: '审核1' }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.typingDelays), [])
  await editor.focus()
  await editor.evaluate((area, index) => area.setSelectionRange(index, index + 1), first.indexOf('0'))
  await page.keyboard.type('2')
  await node('A').filter({ hasText: '审核2' }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.typingDelays), [46])
  // A compact declaration can still expand into many nodes and links.
  const chain = Array.from({ length: 85 }, (_, i) => 'N' + i).join(' --> ')
  const dense = first + ' --> ' + chain
  assert.ok(dense.length <= 800)
  await load(dense)
  await editor.focus()
  await editor.evaluate((area, index) => area.setSelectionRange(index, index + 1), dense.indexOf('0'))
  await page.keyboard.insertText('单')
  await node('A').filter({ hasText: '审核单' }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.typingDelays), [46, 100])
  await page.keyboard.press('Control+z')
  await node('A').filter({ hasText: '审核0' }).waitFor()
  assert.equal(await editor.inputValue(), dense)
  await page.evaluate(() => { window.setTimeout = window.originalTimeout })
  console.log('Canvas commits render immediately and source typing remains debounced')
  const chars = fc.constantFrom(
    'A"B',
    '中文[预算](一)',
    '路径\\',
    '\\n',
    '&amp;',
    '#124;',
    '|',
    '😀',
    '#35;',
    '双"引号',
    '\\\\',
    '<br>',
    '题目',
    'x&y',
    '〈内容〉',
  )
  const source = {
    flow: 'flowchart TD\n  X[编辑这里] --> Y',
    mind: '---\nconfig:\n  layout: dagre\n---\nmindmap\n  根\n    X[编辑这里]\n    乙',
    edge: 'flowchart TD\n  X -->|编辑这里| Y',
  }
  for (const [type, code] of Object.entries(source)) {
    await load(code)
    const edge = type === 'edge'
    const item = edge
      ? page.locator('.diagram g.is-edge-label-editable')
      : node(type === 'mind' ? 'node_1' : 'X')
    const field = edge ? page.getByLabel('连接线文字', { exact: true }) : inline
    const verify = async (text) => {
      await item.dblclick()
      await field.fill(text)
      await field.press('Enter')
      await field.waitFor({ state: 'hidden' })
      await ready()
      await item.waitFor()
      assert.equal((await item.textContent()).trim(), text)
      await item.dblclick()
      assert.equal(await field.inputValue(), text)
      await field.press('Escape')
      const [download] = await Promise.all([page.waitForEvent('download'), exportSvg.click()])
      const svg = await readFile(await download.path(), 'utf8')
      const labels = await page.evaluate((svg) => {
        const root = new DOMParser().parseFromString(svg, 'image/svg+xml')
        return Array.from(root.querySelectorAll('g.node, g.rough-node, g.mindmap-node, g.edgeLabel'), (el) =>
          el.textContent.trim(),
        )
      }, svg)
      assert.ok(labels.includes(text), JSON.stringify({ type, labels, text }))
    }
    await verify('他说"好"')
    await verify('中文[预算](一)')
    await verify('D:\\new\\')
    await fc.assert(
      fc.asyncProperty(fc.array(chars, { minLength: 1, maxLength: 4 }), async (parts) =>
        verify('字' + parts.join('')),
      ),
      { seed: 90123, numRuns: 12, endOnFailure: true },
    )
    console.log('Preview, editor and exported SVG agree on text for', type)
  }
  const shapes = [
    ['[', ']'],
    ['(', ')'],
    ['((', '))'],
    ['[[', ']]'],
    ['[(', ')]'],
    ['([', '])'],
    ['(((', ')))'],
    ['>', ']'],
    ['{', '}'],
    ['{{', '}}'],
    ['[/', '\\]'],
    ['[\\', '/]'],
    ['[/', '/]'],
    ['[\\', '\\]'],
  ]
  const rows = shapes.map(([open, close], i) => 'A' + i + open + '中文' + i + close + ' --> B' + i)
  await load('flowchart TD\n' + rows.join('\n'))
  assert.equal(await nodes.count(), 2 * shapes.length)
  for (const [i, [start, end]] of shapes.entries()) {
    const source = 'flowchart TD\nP --> T' + start + '编辑' + end + ' --> B'
    await load(source)
    await node('T').dblclick()
    await inline.fill('校对')
    await inline.press('Enter')
    await inline.waitFor({ state: 'hidden' })
    await ready()
    assert.equal(await editor.inputValue(), source.replace('编辑', '"校对"'))
    assert.equal((await node('T').textContent()).trim(), '校对', rows[i])
    await node('T').click()
    await page.keyboard.press('Tab')
    await inline.waitFor()
    assert.equal(await nodes.count(), 4)
    assert.equal(await editor.inputValue(), source.replace('编辑', '"校对"'))
    await inline.press('Enter')
    await ready()
    assert.ok((await editor.inputValue()).includes('T --> newNode1['))
  }
  console.log('All 14 flowchart shapes retain their delimiters and accept Tab after a rename')
})

await studio(async ({ page, load, editor, ready, button }) => {
  const diagram = 'flowchart LR\n S --> A\n A -->|通过| B\n A -->|驳回| B\n B --> A\n B --> E\n linkStyle 1 stroke:green\n linkStyle 2 stroke:red,stroke-width:3px'
  const source = '~~~mermaid\n' + diagram + '\n~~~\n~~~mermaid\n' + diagram + '\n~~~'
  await load(source)
  const edge = page.locator('.diagram path[data-id="L_A_B_2"]')
  const open = async () => {
    await page.locator('.diagram path[data-id="L_A_B_2"] + .edge-hit-area').press('Shift+F10')
    await page.getByRole('menuitem', { name: '连线外观' }).click()
    await button('虚线').click()
  }
  await open()
  await page.getByRole('dialog').getByText('取消').click()
  assert.equal(await editor.inputValue(), source)
  await open()
  await button('应用外观').click()
  const next = source.replace('-->|驳回|', '-.->|驳回|')
  await page.waitForFunction(s => document.querySelector('.code-input').value === s, next)
  await ready()
  assert.ok(await edge.evaluate(p => parseFloat(getComputedStyle(p).strokeDasharray) > 0 && getComputedStyle(p).strokeWidth === '3px'))
  await page.getByTitle('撤销（Cmd/Ctrl+Z）').click()
  await ready()
  assert.equal(await editor.inputValue(), source)
})
