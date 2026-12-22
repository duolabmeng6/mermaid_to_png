import {studio} from './studio.mjs'
import assert from 'node:assert/strict'
await studio(async({page,button,ready,node,inline,editor})=>{
 await ready()
 await node('A').click()
 await button('拖动连接节点').dragTo(node('E'))
 await page.waitForFunction(()=> /A\s*-->\s*E/.test(document.querySelector('.code-input').value))
 await ready()
 for(const [name,label] of [['添加判断','需要审批吗'], ['添加分支','提交报销']]){
   await node('B').click()
   await button(name).click()
   await inline.fill(label)
   await inline.press('Enter')
   await ready()
   assert.ok((await editor.inputValue()).includes(label))
 }
})
