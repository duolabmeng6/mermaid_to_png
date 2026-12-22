import {studio} from './studio.mjs'
import assert from 'node:assert/strict'
await studio(async({page,button,load})=>{
await load('flowchart TD\n A{通过吗} --> B[付款]\n C[补交]')
await button('完成绘图').click()
const panel=page.getByRole('dialog',{name:'绘图检查'})
assert.match(await panel.innerText(),/另一条分支/)
await panel.getByText(/还没有连接其他步骤/).click()
await button('完成绘图').click()
await button('预览并导出 PNG').click()
await page.locator('.png-preview-dialog[open] img').waitFor()
})

await studio(async ({ page, button, load, editor, ready }) => {
  const source = 'flowchart TD\nA[主管审批] --> B{通过吗}\nB -->|通过| C[打款]\nB -->|驳回| D[重新提交]'
  await load(source)
  await button('连接模式').click()
  const panel = page.getByRole('dialog', { name: '绘图检查' })
  await button('完成绘图').click()
  await panel.getByText(/是否需要连回审批/).click()
  const target = page.getByRole('combobox', { name: '查找连接目标' })
  await target.fill('主管')
  assert.equal(await editor.inputValue(), source)
  await target.press('Enter')
  await ready()
  await button('完成绘图').click()
  assert.match(await panel.innerText(), /未发现明显的结构问题/)
  assert.match(await panel.innerText(), /4 个节点 · 4 条连线/)
})
