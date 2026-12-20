import { pick } from './picker.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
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

const graph = `mindmap
  root((售后服务))
    提交申请
      选择订单
      上传凭证
    人工审核
      核对凭证
      主管复核
    处理结果
      原路退款
      退回补充
    回访
      发短信
      收集评价`

await studio(async ({ page, load, nodes, node, editor, inline, exportSvg, ready, button, shot }) => {
  const frame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const parent = node('node_7')
  const zoom = page.getByLabel('预览缩放', { exact: true })
  const visible = async locator => {
    const stage = await page.locator('.preview-stage').boundingBox()
    const box = await locator.boundingBox()
    assert.ok(box.x >= stage.x - 1 && box.x + box.width <= stage.x + stage.width + 1 &&
      box.y >= stage.y - 1 && box.y + box.height <= stage.y + stage.height + 1, JSON.stringify({ stage, box }))
  }
  const positions = async () => {
    await frame()
    return nodes.evaluateAll(elements => Object.fromEntries(elements.map(el => {
      const r = el.getBoundingClientRect()
      return [el.textContent.trim(), { x: r.left + r.width / 2, y: r.top + r.height / 2,
        w: r.width, h: r.height, xy: el.getAttribute('transform') }]
    })))
  }
  const stable = async original => {
    const next = await positions()
    let max = 0
    for (const [name, b] of Object.entries(original)) {
      const a = next[name]
      assert.equal(a.xy, b.xy, name)
      max = Math.max(max, Math.hypot(a.x - b.x, a.y - b.y))
      for (const other of Object.values(next)) {
        if (a === other) continue
        assert.ok(Math.abs(a.x - other.x) >= (a.w + other.w) / 2 ||
          Math.abs(a.y - other.y) >= (a.h + other.h) / 2, JSON.stringify({ a, other }))
      }
    }
    // A different installed CJK font can change the viewBox a little.
    assert.ok(max < 15, 'Unexpected displacement: ' + max)
    return max
  }
  await load(graph)
  await pick(page.getByLabel('图表主题', { exact: true }), 'business-blue')
  await ready()
  const before = await positions()
  await shot('radial-before')
  for (let i = 0; i < 2; i++) {
    if (!i) await parent.click()
    await page.keyboard.press('Tab')
    await inline.waitFor()
    await stable(before)
    await visible(parent)
    await visible(inline)
    await inline.fill('转人工处理')
    await inline.press('Enter')
    await ready()
    await node('node_10').and(page.locator(':focus')).waitFor()
    const max = await stable(before)
    await shot('radial-after')
    if (!i) {
      const [file] = await Promise.all([page.waitForEvent('download'), exportSvg.click()])
      const svg = await readFile(await file.path(), 'utf8')
      const saved = await page.evaluate(markup => Array.from(
        new DOMParser().parseFromString(markup, 'image/svg+xml').querySelectorAll('g.mindmap-node'),
        n => n.getAttribute('transform')), svg)
      assert.deepEqual(saved, await nodes.evaluateAll(all => all.map(n => n.getAttribute('transform'))))
      await node('node_10').focus()
    }
    await page.keyboard.press('Control+z')
    await ready()
    await parent.and(page.locator(':focus')).waitFor()
    await stable(before)
    assert.equal(await editor.inputValue(), graph)
    console.log('Radial · max displacement after edit (px)', max)
  }
  await page.keyboard.press('Control+Shift+z')
  await ready()
  await stable(before)
  assert.match(await editor.inputValue(), /转人工处理/)
  await pick(zoom, '1.25')
  const right = node('node_3')
  await right.click()
  await page.keyboard.press('Tab')
  await inline.waitFor()
  await frame()
  await visible(right)
  await visible(inline)
  assert.equal(await zoom.getAttribute('value'), '1.25')
  await shot('radial-zoom')
  await inline.press('Escape')
  await ready()
  await right.and(page.locator(':focus')).waitFor()
  await visible(right)
  assert.equal(await zoom.getAttribute('value'), '1.25')
  await button('重新适应窗口').click()
  await frame()
  assert.equal(await zoom.getAttribute('value'), 'fit')
  await stable(before)
  console.log('Radial · repeat Tab, undo parent, redo, SVG, visibility at 125%, cancel and fit OK')
})
