import assert from 'node:assert/strict'
import { pick } from './picker.mjs'
import { downloadBytes, studio } from './studio.mjs'

const refund = [
  'flowchart TD',
  '  H{审核是否通过} -->|驳回| I[填写驳回原因]',
  '  H -->|通过| L([原路退款])',
  '  style H fill:#fff3e0,stroke:#f57c00',
  '  style I fill:#ffebee,stroke:#e53935,stroke-width:1.5px,font-size:22px',
  '  classDef approved fill:#e8f5e9,stroke:#43a047',
  '  class L approved',
].join('\n')

await studio(async ({ page, button, node, editor, ready, load, shot, exportSvg }) => {
  const palette = button('颜色')
  const bar = page.getByRole('region', { name: '节点颜色' })
  const dialog = page.getByRole('dialog', { name: '节点外观' })
  const field = name => dialog.getByLabel(name + ' HEX')
  const click = async name => {
    await button(name).click()
    await ready()
  }
  const selected = () => page.locator('.is-node-selected').evaluateAll(nodes => nodes.map(n => n.dataset.id).sort())
  await load(refund)
  await pick(page.getByLabel('图表主题', { exact: true }), 'business-blue')
  await ready()
  await palette.click()
  assert.ok(await button('蓝色配色').isDisabled())
  assert.ok(await button('自定义').isDisabled())
  assert.ok(await bar.evaluate(el => el.scrollWidth <= el.clientWidth))
  await node('I').click()
  await button('蓝色配色').hover()
  assert.equal(await bar.locator('.sample').evaluate(el => el.style.backgroundColor), 'rgb(227, 242, 253)')
  assert.equal(await editor.inputValue(), refund)
  await button('自定义').click()
  assert.equal(await field('填充色').inputValue(), '#FFEBEE')
  assert.equal(await field('边框色').inputValue(), '#E53935')
  await field('边框色').fill('oops')
  await button('应用外观').click()
  await dialog.getByRole('alert').waitFor()
  await field('边框色').fill('05a')
  await click('应用外观')
  const edited = await editor.inputValue()
  assert.ok(edited.startsWith(refund))
  assert.match(edited, /\nstyle I stroke:#0055aa\n/)
  assert.deepEqual(await selected(), ['I'])
  await click('撤销上一步操作')
  assert.equal(await editor.inputValue(), refund)
  await click('重做上一步操作')
  assert.equal(await editor.inputValue(), edited)

  await node('I').click()
  await node('H').click({ modifiers: ['Shift'] })
  await button('自定义').click()
  assert.equal(await field('填充色').inputValue(), '')
  assert.equal(await field('边框色').inputValue(), '')
  await field('文字色').fill('#793412')
  await click('应用外观')
  assert.deepEqual(await selected(), ['H', 'I'])
  const batch = await editor.inputValue()
  assert.match(batch, /\nstyle I stroke:#0055aa,color:#793412\n/)
  assert.match(batch, /\nstyle H color:#793412\n/)
  await click('蓝色配色')
  assert.deepEqual(await selected(), ['H', 'I'])
  assert.equal(await button('蓝色配色').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await node('I').locator('rect.label-container, :scope > rect').evaluate(el => {
    const style = getComputedStyle(el)
    return [style.fill, style.stroke, style.strokeWidth]
  }), ['rgb(227, 242, 253)', 'rgb(25, 118, 210)', '1.5px'])
  await shot('node-colors')

  // Download the real files to check the new pixels and keep selection UI out of exports.
  const svg = (await downloadBytes(exportSvg)).toString()
  assert.match(svg, /fill(?:\s*:\s*|=")#e3f2fd/i)
  assert.doesNotMatch(svg, /is-node-selected|is-node-editable/)
  await button('导出 PNG').click()
  const png = await downloadBytes(page.locator('.png-preview-dialog[open] a[download]'))
  assert.ok(await page.evaluate(async base64 => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + base64
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const { data } = ctx.getImageData(0, 0, img.width, img.height)
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 227 && data[i + 1] === 242 && data[i + 2] === 253) return true
    }
    return false
  }, png.toString('base64')))
  await page.keyboard.press('Escape')
  await click('恢复原色')
  assert.equal(await editor.inputValue(), refund)
  assert.ok(await button('恢复原色').isDisabled())
  await node('L').click()
  await button('自定义').click()
  assert.equal(await field('填充色').inputValue(), '#E8F5E9')
  await field('填充色').fill('#ffffff')
  await button('取消').click()
  assert.equal(await editor.inputValue(), refund)
  await button('红色配色').press('Escape')
  assert.equal(await palette.getAttribute('aria-expanded'), 'false')

  const second = '\n~~~\n\n## 第二张图\n~~~mermaid\nflowchart LR\nI[同名节点]\n~~~'
  await load('## 第一张图\n~~~mermaid\n' + refund + second)
  await node('I').click()
  await palette.click()
  await click('绿色配色')
  assert.ok((await editor.inputValue()).endsWith(second))
  await page.locator('.thumbnail-card').nth(1).click()
  await ready()
  assert.equal(await palette.getAttribute('aria-expanded'), 'false')
  assert.deepEqual(await selected(), [])
  await load('flowchart LR\n A[申请] --> B[完成]')
  await button('图片排版 设置').click()
  await button('手绘').click()
  await ready()
  await node('A').click()
  await palette.click()
  await click('蓝色配色')
  assert.equal(await button('蓝色配色').getAttribute('aria-pressed'), 'true')
  await button('自定义').click()
  assert.equal(await field('填充色').inputValue(), '#E3F2FD')
  assert.equal(await field('边框色').inputValue(), '#1976D2')
  await button('取消').click()
  await button('关闭颜色工具').click()
  const focus = item => item.and(page.locator(':focus')).waitFor()
  await node('B').click()
  await page.keyboard.press('Alt+F10')
  await page.keyboard.press('Tab')
  await focus(button('修改选中节点颜色'))
  await page.keyboard.press('Enter')
  await focus(button('蓝色配色'))
  await page.keyboard.press('ArrowLeft')
  await focus(button('灰色配色'))
  await page.keyboard.press('ArrowRight')
  await focus(button('蓝色配色'))
  await page.keyboard.press('ArrowRight')
  await focus(button('绿色配色'))
  await page.keyboard.press('Enter')
  await ready()
  await page.keyboard.press('Escape')
  await focus(node('B'))
  await palette.press('Enter')
  await focus(button('绿色配色'))
  await page.keyboard.press('Escape')
  await focus(palette)
  await load('mindmap\n  退款\n    审核')
  assert.equal(await palette.count(), 0)
  console.log('Node colors: native styles, presets, multi-select, undo, PNG/SVG and diagram isolation passed')
})
