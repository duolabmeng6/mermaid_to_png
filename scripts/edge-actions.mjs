import {studio} from './studio.mjs'
import assert from 'node:assert/strict'
await studio(async({page,load,ready,button,editor})=>{
await load('flowchart TD\n A[审查] --> B[付款]')
const edge=page.locator('.diagram path.edge-hit-area').first()
const hover=async()=>{const pt=await edge.evaluate(e=>{const {x,y}=e.getPointAtLength(e.getTotalLength()/2).matrixTransform(e.getScreenCTM());return [x,y]});await page.mouse.move(...pt)}
await hover()
await button('文字').click()
await button('通过').click()
await ready()
await page.mouse.move(10,10)
await hover()
await button('＋ 插入步骤').click()
const f=page.getByLabel('步骤名称',{exact:true})
await f.fill('核对');await f.press('Enter');await ready()
assert.match(await editor.inputValue(),/核对/)
})


await studio(async({page,load,ready,editor,button})=>{
await load('flowchart TD\n A[审查] --> B[付款]')
for(const [preset,color] of [['通过','#15803d'],['驳回','#dc2626'],['返回 · 虚线','#7c3aed']]){
await page.locator('.diagram path.edge-hit-area').first().press('Shift+F10')
await page.getByRole('menuitem').filter({hasText:'连线外观'}).click()
await button(preset).click()
await button('应用外观').click()
await page.getByRole('dialog',{name:'连线外观'}).waitFor({state:'hidden'})
await ready()
assert.ok((await editor.inputValue()).includes(color))
}
assert.ok((await editor.inputValue()).includes('-.->'))
})
