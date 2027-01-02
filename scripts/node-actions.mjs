import {studio} from './studio.mjs'
import assert from 'node:assert/strict'
await studio(async({page,button,ready,node,inline,editor})=>{
 await ready()
 await node('A').click()
 await button('连接到…').dragTo(node('E'))
 await page.waitForFunction(()=> /A\s*-->\s*E/.test(document.querySelector('.code-input').value))
 await ready()
 await node('A').click()
 await button('添加判断').click()
 await inline.fill('需要审批吗')
 await inline.press('Enter')
 await ready()
 assert.ok((await editor.inputValue()).includes('需要审批吗'))
 // The built-in example already has yes/no. A third outcome is still
 // available through the explicit form rather than another one-click add.
 await node('B').click()
 await button('去「是」分支').click()
 await node('C').and(page.locator(':focus')).waitFor()
 await node('B').click()
 await button('自定义分支').click()
 const custom=page.getByRole('dialog',{name:'自定义分支'})
 await custom.getByLabel('分支条件').fill('通过')
 await custom.getByLabel('下一步名称').fill('提交报销')
 await button('添加分支').click()
 await custom.waitFor({state:'hidden'})
 await ready()
 assert.match(await editor.inputValue(),/B -->\|"通过"\| newNode\d+\["提交报销"\]/)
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
 const link = button('连接到…')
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
 const paired=await editor.inputValue()
 for(const [label,result] of [['是','通过'],['否','驳回']]){
   assert.equal(await button(result+'分支').count(),0)
   await button('去「'+label+'」分支').click()
   await page.locator('.diagram g.is-node-selected:focus').filter({hasText:result}).waitFor()
   assert.equal(await editor.inputValue(),paired)
   await node('B').click()
 }
 await button('撤销上一步操作').click()
 assert.equal(await editor.inputValue(),initial)
})

await studio(async({node,editor,button,load,page})=>{
 const source='flowchart TD\n A[提交] --已签名--> B{主管审批}\n B-.复核未通过.->C[补资料]-->A\n B ==复核通过==> D[打款]'
 await load(source)
 for(const [label, target] of [['复核通过','打款'], ['复核未通过','补资料']]) {
   await node('B').click()
   await button('去「'+label+'」分支').click()
   await page.locator('.diagram g.is-node-selected:focus').filter({hasText:target}).waitFor()
   assert.equal(await editor.inputValue(),source)
 }
})
