import assert from 'node:assert/strict'
import { studio } from './studio.mjs'

const service = { revision: 'test', model: 'test-local', remember: true, apiKey: 'private-synthetic', stream: false, base: 'https://local.invalid/v1' }
const projection = { ops: [
  { op: 'insert', from: 'n1', to: 'out1', id: 'x1', text: '财务复核' },
  { op: 'insert', from: 'x1', to: 'out1', id: 'x2', text: '超过一万元？', shape: 'diamond' },
  { op: 'label', from: 'x2', to: 'out1', text: '否' },
  { op: 'add', from: 'x2', id: 'x3', text: '老板审批', condition: '是' },
  { op: 'connect', from: 'x3', to: 'out1' },
] }
await studio(async ({ page, button, editor, load, node, ready, shot }) => {
  const source = '# 保留正文\n~~~mermaid\nflowchart TD\nPrivate[提交报销] --> B[部门审批] --> Z[批准打款]\n%% 机密说明\n~~~\n# 另一个\n~~~mermaid\nflowchart TD\nB[不发送另一张图] --> Other\n~~~'
  const dialog = page.getByRole('dialog', { name: 'AI 修改选中内容' })
  const prompt = dialog.getByLabel('选区修改要求')
  const open = async () => {
    await node('B').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'AI 修改选中内容' }).click()
    await dialog.waitFor()
  }
  await load(source)
  await open()
  await button('配置 AI 助手').click()
  await button('关闭设置').click()
  await button('取消').first().click()
  await dialog.waitFor({ state: 'hidden' })
  await page.evaluate(s => localStorage.setItem('mermaid-image-studio:assistant:v1', JSON.stringify(s)), service)
  const requests = []
  let release
  await page.route('https://local.invalid/v1/chat/completions', async route => {
    const { messages } = route.request().postDataJSON()
    requests.push(messages)
    const { request } = JSON.parse(messages.at(-1).content)
    if (request === '等待') await new Promise(resolve => { release = resolve })
    const reply = request === '插入核验' ? { ops: [{ ...projection.ops[0], text: '核验发票' }] }
      : request === '越界' ? { ops: [{ op: 'rename', id: 'out1', text: '不可覆盖' }] } : projection
    await route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: 'stop' }] } }).catch(() => {})
  })
  await page.reload()
  await ready()
  await open()
  await prompt.fill('添加财务复核，超一万需要老板审批')
  await dialog.getByText(/查看发送内容/).click()
  assert.doesNotMatch(await dialog.locator('pre').innerText(), /Private|提交报销|批准打款|机密说明|保留正文|另一张图|private-synthetic/)
  assert.equal(requests.length, 0)
  await dialog.getByText(/查看发送内容/).click()
  await shot('selection-entry')
  await prompt.fill('越界')
  await button('生成修改预览').click()
  await dialog.getByRole('alert').filter({ hasText: '选区外' }).waitFor()
  assert.equal(await editor.inputValue(), source)
  await prompt.fill('等待')
  const sending = page.waitForRequest('https://local.invalid/v1/chat/completions')
  await button('生成修改预览').click()
  await sending
  await button('停止生成').click()
  release()
  await prompt.fill('添加财务复核，超一万需要老板审批')
  await button('生成修改预览').click()
  await dialog.locator('.visual .node[data-mark="added"]').filter({ hasText: '老板审批' }).waitFor()
  assert.equal(await editor.inputValue(), source)
  assert.equal(requests.length, 3)
  assert.doesNotMatch(JSON.stringify(requests), /Private|提交报销|批准打款|机密说明|保留正文|另一张图|private-synthetic/)
  await shot('selection-proposal')
  await button('应用选区修改').click()
  await dialog.waitFor({ state: 'hidden' })
  await ready()
  const applied = await editor.inputValue()
  assert.ok(applied.includes('老板审批') && applied.includes('超过一万元'))
  assert.equal(applied.split('%% 机密说明')[1], source.split('%% 机密说明')[1])
  await button('撤销上一步操作').click()
  await ready()
  assert.equal(await editor.inputValue(), source)
  await open()
  await prompt.fill('插入核验')
  await button('生成修改预览').click()
  await dialog.getByText('原有步骤均保留').waitFor()
  await button('新增 1 步').click()
  await dialog.locator('.node[data-located]').filter({ hasText:'核验发票' }).waitFor()
  await button('删除 1 条连线').click()
  await dialog.locator('.edge[data-located][data-mark="removed"]').waitFor()
  await shot('insertion-summary')
  await button('新增 2 条连线').click()
  const line = dialog.locator('.edge[data-located][data-mark="added"]')
  const first = await line.getAttribute('data-flow-edge')
  await button('新增 2 条连线').click()
  assert.notEqual(await line.getAttribute('data-flow-edge'), first)
  await button('应用选区修改').click()
  await ready()
  assert.match(await editor.inputValue(), /核验发票/)
  await button('撤销上一步操作').click()
  await ready()
  assert.equal(await editor.inputValue(), source)
  await node('B').click()
  await node('Z').click({ modifiers: ['Shift'] })
  await open()
  assert.match(await dialog.innerText(), /修改范围 · 2 个节点/)
  await page.keyboard.press('Escape')
  await node('B').click()
  await open()
  await dialog.getByRole('checkbox').check()
  assert.match(await dialog.innerText(), /修改范围 · 2 个节点/)
  await button('自动配色').click()
  assert.match(await prompt.inputValue(), /配色/)
  await page.keyboard.press('Escape')
  assert.equal(await editor.inputValue(), source)
})
