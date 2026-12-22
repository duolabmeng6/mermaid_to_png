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
