import { studio } from './studio.mjs'
import assert from 'node:assert/strict'
import * as fc from 'fast-check'
import { readFile } from 'node:fs/promises'

await studio(async ({ page, load, node, nodes, editor, inline, ready, exportSvg }) => {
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
        return Array.from(root.querySelectorAll('g.node, g.rough-node, g.edgeLabel'), (el) =>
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
