import {studio} from './studio.mjs'
import assert from 'node:assert/strict'
await studio(async({page,button,ready,node,inline,editor})=>{
 await ready()
 await node('A').click()
 await button('拖动连接节点').dragTo(node('E'))
 await page.waitForFunction(()=> /A\s*-->\s*E/.test(document.querySelector('.code-input').value))
 await ready()
 for(const [name,label] of [['添加判断','需要审批吗'], ['通过分支','提交报销']]){
   await node(name === '添加判断' ? 'A' : 'B').click()
   await button(name).click()
   await inline.fill(label)
   await inline.press('Enter')
   await ready()
   assert.ok((await editor.inputValue()).includes(label))
 }
})


await studio(async({page,node,button,load,ready,editor,inline})=>{
await load('flowchart TD\n A[审核]')
await node('A').click()
await button('转为判断').click()
await page.waitForFunction(()=>document.querySelector('.code-input').value.includes('A{'))
await ready()
for(const [name,target] of [['通过','付款'],['驳回','补交']]){
await node('A').click()
await button(name+'分支').click()
await inline.fill(target);await inline.press('Enter');await ready()
assert.ok((await editor.inputValue()).includes(name))
}
})
await studio(async({page,node,button,load,editor})=>{
 await load('flowchart TD\n A[主管审批] --> B[补交] --> C[重新提交]')
 const link = button('拖动连接节点')
 await node('C').click()
 const initial = await node('A').boundingBox()
 await link.click()
 const hint = page.getByText('点击要连接的节点 · Esc 取消')
 await hint.waitFor()
 const suggestion = button('虚线连回「主管审批」')
 await suggestion.waitFor()
 const [text, action] = await Promise.all([hint.boundingBox(), suggestion.boundingBox()])
 assert.ok(text.y >= action.y + action.height || text.x >= action.x + action.width)
 assert.deepEqual(await node('A').boundingBox(), initial)
 await page.keyboard.press('Escape')
 await link.click()
 await node('A').click()
 await page.getByText('已连接「重新提交」→「主管审批」').waitFor()
 assert.match(await editor.inputValue(),/C --> A/)
})


await studio(async({node,editor,button,load,page,ready})=>{
 const initial='flowchart TD\n A[申请] --> B{通过吗}'
 await load(initial)
 await node('B').click()
 await button('生成是/否').click()
 await page.locator('.diagram .edgeLabel').filter({hasText:'否'}).first().waitFor()
 await ready()
 await button('撤销上一步操作').click()
 assert.equal(await editor.inputValue(),initial)
})
