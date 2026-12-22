import { studio } from './studio.mjs'
import assert from 'node:assert/strict'
await studio(async ({page,button,ready,editor})=>{
 await ready()
 for(const name of ['报销','审批','请假','退款']){
   await button('新建文档').click()
   await button(name).click()
   assert.equal(await page.locator('dialog[open] input:not([type])').first().inputValue(),name+'流程图')
   await button('创建并打开').click()
   await ready()
   assert.ok((await editor.inputValue()).includes(name))
 }
 await button('管理文档').click()
 assert.equal(await page.locator('.doc-info').count(),4)
})
