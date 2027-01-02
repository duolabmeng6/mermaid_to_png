import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { downloadFrom, studio } from './studio.mjs'

async function unobstructed(page, selector) {
  await page.locator(selector).waitFor()
  await page.waitForFunction(selector => {
    const box = document.querySelector(selector)?.getBoundingClientRect()
    if (!box || !box.width || box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight) return false
    const targets = '.diagram g.is-node-editable, .diagram g.edgeLabel, .inline-node-editor, .map'
    return [...document.querySelectorAll(targets)].every(el => {
      const r = el.getBoundingClientRect()
      return r.right <= box.left || r.left >= box.right || r.bottom <= box.top || r.top >= box.bottom
    })
  }, selector)
}

let expensePng

// Draw from the welcome screen without a template, source input or manual zoom.
await studio(async ({ page, button, inline, shot }) => {
  const step = name => page.locator('.diagram g.is-node-editable').filter({ hasText: new RegExp('^' + name + '$') })
  // Time existing interactions without counting Playwright's actionability waits.
  const samples = []
  const profile = process.env.PROFILE_APPROVAL
  const commit = async (control, expected) => {
    const event = control === inline ? 'keydown' : 'click'
    if (profile) await control.evaluate((element, { event, expected }) => {
      window.measuredStep = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Missing preview step ' + expected)), 6000)
        element.addEventListener(event, () => {
          const start = performance.now()
          const observer = new MutationObserver(() => {
            const done = typeof expected === 'number'
              ? document.querySelectorAll('.diagram path.edge-hit-area').length === expected
              : [...document.querySelectorAll('.diagram g.is-node-editable')].some(node => node.textContent === expected)
            if (!done) return
            observer.disconnect()
            clearTimeout(timer)
            const dom = performance.now() - start
            requestAnimationFrame(() => resolve([dom, performance.now() - start]))
          })
          observer.observe(document.body, { childList: true, attributes: true, subtree: true })
        }, { capture: true, once: true })
      })
    }, { event, expected })
    if (control === inline) await control.press('Enter')
    else await control.click()
    if (profile) samples.push(await page.evaluate(() => window.measuredStep))
  }
  const add = async (action, name) => {
    await button(action).click()
    await inline.fill(name)
    await commit(inline, name)
    await step(name).waitFor()
  }
  await shot('welcome')
  await button('画流程图').click()
  await page.getByLabel('第一个节点名称').fill('发起差旅报销')
  await shot('start')
  await commit(button('开始绘图'), '发起差旅报销')
  await add('下一步', '主管审批')
  await add('添加判断', '通过吗？')
  await commit(button('生成是/否'), '驳回')
  await step('驳回').waitFor()
  await step('通过吗？').and(page.locator(':focus')).waitFor()
  await unobstructed(page, '#preview-toast-host .toast')
  const stage = await page.locator('.preview-stage').boundingBox()
  for (const name of ['通过吗？', '通过', '驳回']) {
    const box = await step(name).boundingBox()
    assert.ok(box.x >= stage.x && box.x + box.width <= stage.x + stage.width &&
      box.y >= stage.y && box.y + box.height <= stage.y + stage.height,
      name + ' outside the viewport ' + JSON.stringify({ stage, box }))
  }
  if (process.env.SHOTS) {
    await page.mouse.move(3, 3)
    await page.locator('#preview-toast-host .toast').evaluate(el =>
      Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {}))))
  }
  await shot('decision-pair')
  await step('驳回').click()
  await unobstructed(page, '.node-quick')
  await button('下一步').click()
  await inline.waitFor()
  await unobstructed(page, '#inline-keys')
  await inline.press('Escape')
  await step('通过').click()
  await unobstructed(page, '.node-quick')
  const rename = async (from, name) => {
    await step(from).dblclick()
    await inline.fill(name)
    await commit(inline, name)
    await step(name).waitFor()
  }
  const review = page.getByRole('dialog', { name: '绘图检查' })
  const wires = page.locator('.diagram path.edge-hit-area')
  const checkCount = n => page.waitForFunction(count =>
    document.querySelectorAll('.diagram path.edge-hit-area').length === count, n)
  await rename('通过', '财务打款')
  await rename('驳回', '驳回并说明原因')
  await step('驳回并说明原因').click()
  await add('下一步', '补充发票')
  await add('下一步', '重新提交')
  await checkCount(6)
  if (process.env.SHOTS) await page.locator('.toast').waitFor({ state: 'detached' })
  await button('完成绘图').click()
  await review.getByText(/是否需要连回审批/).waitFor()
  await shot('missing-return')
  await review.getByText(/是否需要连回审批/).click()
  const back = button('虚线连回「主管审批」')
  await back.waitFor()
  await shot('return-choice')
  await commit(back, 7)
  await checkCount(7)
  await commit(button('撤销上一步操作'), 6)
  await checkCount(6)
  await commit(button('重做上一步操作'), 7)
  await checkCount(7)
  if (profile) {
    assert.equal(samples.length, 11)
    console.log('Approval steps [DOM, RAF] ms', JSON.stringify(samples.map(pair => pair.map(ms => +ms.toFixed(2)))))
  }
  await button('重新适应窗口').click()
  await page.locator('.save-status').filter({ hasText: '已保存到本地' }).waitFor()
  if (process.env.SHOTS) await page.locator('.toast').waitFor({ state: 'detached' })
  await shot('all-steps')
  await button('完成绘图').click()
  await review.getByText('未发现明显的结构问题').waitFor()
  assert.match(await review.innerText(), /7 个节点 · 7 条连线/)
  const retry = review.locator('.route').filter({ hasText: '驳回并说明原因' })
  assert.deepEqual(await retry.getByRole('button').allTextContents(),
    ['驳回并说明原因', '补充发票', '重新提交', '主管审批'])
  assert.equal(await review.locator('.route').filter({ hasText: '财务打款' }).count(), 1)
  await shot('checked')
  await button('预览并导出 PNG').click()
  const png = page.locator('.png-preview-dialog[open]')
  await png.locator('img').waitFor()
  await png.getByLabel('包含可编辑源码').check()
  await shot('png-export')
  const download = await downloadFrom(button('下载可编辑 PNG'))
  const image = await readFile(await download.path())
  assert.equal(image.toString('hex', 0, 8), '89504e470d0a1a0a')
  assert.ok(image.includes('mermaid-image-studio-document'))
  expensePng = { name: download.suggestedFilename(), mimeType: 'image/png', buffer: image }
  if (process.env.SHOTS) await download.saveAs(process.env.SHOTS + '/expense.png')
  await page.reload()
  await step('重新提交').waitFor()
  assert.equal(await wires.count(), 7)
  const strokes = await page.locator('.diagram path.is-edge-editable').evaluateAll(paths =>
    paths.map(path => [getComputedStyle(path).stroke, getComputedStyle(path).strokeDasharray]))
  assert.ok(strokes.some(([color, dash]) => color === 'rgb(124, 58, 237)' && dash !== 'none'), JSON.stringify(strokes))
  await button('管理文档').click()
  const manager = page.locator('.manager[open]')
  await manager.locator('tbody tr').first().waitFor()
  assert.equal(await manager.locator('tbody tr').count(), 1)
  assert.match(await manager.locator('.doc-info small').innerText(), /7 个节点 · 发起差旅报销、主管审批/)
  const miniature = manager.locator('.mini img').first()
  await miniature.waitFor()
  assert.ok(await miniature.evaluate(async image => { await image.decode(); return image.naturalWidth > 0 }))
  await shot('library')
  await miniature.click()
  const preview = page.getByRole('dialog', { name: '查看文档' })
  const paper = preview.getByRole('region', { name: '文档图表预览' })
  await paper.locator('img').evaluate(img => img.decode())
  assert.equal(await preview.locator('pre').isVisible(), false)
  await shot('library-chart')
  await button('放大预览').click()
  assert.ok(await paper.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollWidth <= el.clientWidth + 1))
  await shot('library-zoom')
  await preview.getByRole('button', { name: '适应窗口' }).click()
  await preview.getByRole('button', { name: '返回列表' }).click()
  assert.equal(await manager.locator('tbody tr').count(), 1)
  console.log('No-code expense flow: generate, rename, review, return, undo/redo, download editable PNG and reopen one document OK')
})

// A colleague in a fresh browser must be able to continue from the downloaded image.
await studio(async ({ page, button, nodes, inline, shot }) => {
  await button('管理文档').click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button('导入单份文档').click()])
  await chooser.setFiles(expensePng)
  await nodes.filter({ hasText: '补充发票' }).waitFor()
  assert.equal(await nodes.count(), 7)
  await button('完成绘图').click()
  const review = page.getByRole('dialog', { name: '绘图检查' })
  assert.match(await review.innerText(), /7 个节点 · 7 条连线/)
  await review.getByRole('button', { name: '补充发票' }).click()
  await nodes.filter({ hasText: '补充发票' }).dblclick()
  await inline.fill('补充发票及行程单')
  await inline.press('Enter')
  await nodes.filter({ hasText: '补充发票及行程单' }).waitFor()
  await button('完成绘图').click()
  await review.getByRole('button', { name: '补充发票及行程单' }).waitFor()
  assert.match(await review.innerText(), /7 个节点 · 7 条连线/)
  await shot('imported')
  console.log('Editable expense PNG: isolated import, locate a step, rename and verify the return path OK')
})

await studio(async ({ page, node, button, load, editor, ready, inline }) => {
  const original = 'flowchart TD\n A[主管审批] --> B[处理] --> C[财务审批] --> D[处理] --> E[重新提交]'
  await load(original)
  await node('E').click()
  const link = button('连接到…')
  const field = page.getByRole('combobox', { name: '查找连接目标' })
  await link.click()
  await field.fill('处理')
  assert.equal(await page.getByRole('option').count(), 2)
  await page.getByRole('option').filter({ hasText: '上一步 主管审批' }).waitFor()
  await field.fill('重新提交')
  await page.getByText('这是起点，请选择其他节点').waitFor()
  await field.fill('不存在')
  await page.getByText(/找不到可连接的节点/).waitFor()
  await field.press('Escape')
  await node('E').and(page.locator(':focus')).waitFor()
  assert.equal(await editor.inputValue(), original)
  await link.click()
  await field.fill('主管')
  await field.press('Enter')
  await page.getByText('已连接「重新提交」→「主管审批」').waitFor()
  await ready()
  assert.match(await editor.inputValue(), /E --> A/)
  await node('E').and(page.locator(':focus')).waitFor()
  await page.keyboard.press('F2')
  await inline.waitFor()
  assert.equal(await inline.inputValue(), '重新提交')
  await inline.press('Escape')
  await button('撤销上一步操作').click()
  await ready()
  assert.equal(await editor.inputValue(), original)
  await node('A').click()
  await link.click()
  await field.fill('B')
  await page.getByText('已经连接到这个节点了').waitFor()
  await field.fill('处理')
  await page.getByRole('option').filter({ hasText: '上一步 财务审批' }).click()
  await ready()
  assert.match(await editor.inputValue(), /A --> D/)
  await node('A').and(page.locator(':focus')).waitFor()
})

await studio(async ({ page, button, ready, load, editor }) => {
  const source = 'flowchart TD\n A[主管审批] --> B{通过吗}\n B -->|通过| C[打款]\n B -->|驳回| D[补材料] --> E[重新提交]'
  await load(source)
  await button('完成绘图').click()
  await page.getByText(/是否需要连回审批/).click()
  await button('虚线连回「主管审批」').click()
  await ready()
  assert.match(await editor.inputValue(), /E -\.-> A/)
  assert.match(await editor.inputValue(), /stroke:#7c3aed/)
  await button('撤销上一步操作').click()
  await ready()
  assert.equal(await editor.inputValue(), source)
})

await studio(async ({ page, button, inline, load, node, ready, editor }) => {
  const initial = 'flowchart TD\n A{审核}'
  await load(initial)
  for (const [condition, name, color] of [
    ['通过', '付款', 'rgb(21, 128, 61)'],
    ['驳回', '补材料', 'rgb(220, 38, 38)'],
  ]) {
    await node('A').click()
    await button(condition + '分支').click()
    await inline.fill(name)
    await inline.press('Enter')
    await ready()
    const strokes = await page.locator('.diagram path.is-edge-editable')
      .evaluateAll(lines => lines.map(line => getComputedStyle(line).stroke))
    assert.ok(strokes.includes(color), JSON.stringify(strokes))
    await node('A').click()
    assert.ok((await button('去「' + condition + '」分支').getAttribute('title')).includes('「' + name + '」'))
  }
  for (const condition of ['驳回', '通过']) {
    await button('撤销上一步操作').click()
    await ready()
    await node('A').click()
    await button(condition + '分支').waitFor()
    assert.equal(await button('去「' + condition + '」分支').count(), 0)
  }
  assert.equal(await editor.inputValue(), initial)
})

await studio(async ({ page, node, button, load, ready, editor }) => {
  const source = 'flowchart TD\n A{审批} -->|通过| B[打款]\n C[补充材料]'
  await load(source)
  const dialog = page.getByRole('dialog', { name: '自定义分支' })
  const condition = dialog.getByLabel('分支条件')
  const next = dialog.getByLabel('下一步名称')
  const create = async () => {
    await node('A').click()
    await button('自定义分支').click()
    await dialog.waitFor()
  }
  await create()
  await condition.fill('超过 5000 元')
  await condition.press('Enter')
  await next.fill('财务经理复核')
  await next.press('Escape')
  assert.equal(await editor.inputValue(), source)
  await create()
  await condition.fill('超过 5000 元')
  await next.fill('财务经理复核')
  await next.press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  await ready()
  const first = await editor.inputValue()
  assert.match(first, /A -->\|"超过 5000 元"\| newNode1\["财务经理复核"\]/)
  await create()
  await condition.fill('缺少发票')
  await button('连接已有步骤').click()
  await dialog.getByRole('combobox', { name: '已有步骤' }).click()
  await page.getByRole('option', { name: '补充材料' }).click()
  await button('添加分支').click()
  await dialog.waitFor({ state: 'hidden' })
  await ready()
  assert.match(await editor.inputValue(), /A -->\|"缺少发票"\| C/)
  for (const prior of [first, source]) {
    await button('撤销上一步操作').click()
    await ready()
    assert.equal(await editor.inputValue(), prior)
  }
})

// Scrolling a long list must not connect to a hidden first result.
await studio(async ({ page, node, button, load, editor, ready, shot }) => {
  const paths = Array.from({ length: 7 }, (_, j) => Array.from({ length: 12 }, (_, i) =>
    'B' + (100 + j + i * 7) + '[出差审核 ' + (j + 1 + i * 7) + ']').join(' --> '))
  const source = 'flowchart TD\nA[退回并重新提交]\n' + paths.join('\n')
  await load(source)
  const targets = page.getByRole('listbox', { name: '可连接的节点' })
  const field = page.getByRole('combobox', { name: '查找连接目标' })
  const current = targets.getByRole('option', { selected: true })
  await node('A').click()
  await button('连接到…').click()
  await field.click()
  await targets.hover({ position: { x: 30, y: 24 } })
  await page.mouse.wheel(0, 6500)
  await page.waitForFunction(el => el.scrollTop + el.clientHeight >= el.scrollHeight - 1, await targets.elementHandle())
  await targets.getByRole('option', { name: '出差审核 84', exact: true }).waitFor({ timeout: 3000 })
  assert.ok(await targets.getByRole('option').count() < 50)
  const position = () => current.evaluate(el => {
    const bounds = el.closest('[role=listbox]').getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    if (rect.top < bounds.top || rect.bottom > bounds.bottom) throw Error('invisible connection target')
    return Number(el.getAttribute('aria-posinset'))
  })
  const afterWheel = await position()
  assert.ok(afterWheel > 50)
  await field.press('PageUp')
  assert.ok(await position() < afterWheel)
  await field.press('PageDown')
  assert.equal(await position(), afterWheel)
  await shot('link-targets')
  const name = await current.innerText()
  await field.press('Enter')
  await ready()
  assert.ok((await editor.inputValue()).includes('A --> B' + (99 + Number(name.split(' ')[1]))))
  await button('撤销上一步操作').click()
  await ready()
  assert.equal(await editor.inputValue(), source)
})
