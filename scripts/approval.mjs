import assert from 'node:assert/strict'
import { studio } from './studio.mjs'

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

// Draw from the welcome screen without a template, source input or manual zoom.
await studio(async ({ page, button, inline }) => {
  const step = name => page.locator('.diagram g.is-node-editable').filter({ hasText: new RegExp('^' + name + '$') })
  const add = async (action, name) => {
    await button(action).click()
    await inline.fill(name)
    await inline.press('Enter')
    await step(name).waitFor()
  }
  await button('画流程图').click()
  await page.getByLabel('第一个节点名称').fill('发起差旅报销')
  await button('开始绘图').click()
  await add('下一步', '主管审批')
  await add('添加判断', '通过吗？')
  await button('生成是/否').click()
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
  await step('驳回').click()
  await unobstructed(page, '.node-quick')
  await button('下一步').click()
  await inline.waitFor()
  await unobstructed(page, '#inline-keys')
  await inline.press('Escape')
  await step('通过').click()
  await unobstructed(page, '.node-quick')
})

await studio(async ({ page, node, button, load, editor, ready }) => {
  const original = 'flowchart TD\n A[主管审批] --> B[处理] --> C[财务审批] --> D[处理] --> E[重新提交]'
  await load(original)
  await node('E').click()
  const link = button('拖动连接节点')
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
  assert.equal(await editor.inputValue(), original)
  await link.click()
  await field.fill('主管')
  await field.press('Enter')
  await page.getByText('已连接「重新提交」→「主管审批」').waitFor()
  await ready()
  assert.match(await editor.inputValue(), /E --> A/)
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
  }
  for (let i = 0; i < 2; i++) {
    await button('撤销上一步操作').click()
    await ready()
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
