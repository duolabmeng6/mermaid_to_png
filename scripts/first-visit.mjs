import {studio} from './studio.mjs'
import assert from 'node:assert/strict'
await studio(async({page,button,ready,editor})=>{
 await ready()
 const w=page.locator('.welcome')
 await w.waitFor()
 await button('挑选模板').click()
 await page.locator('dialog[open]').waitFor()
 await page.keyboard.press('Escape')
 await button('画思维导图').click()
 await w.waitFor({state:'hidden'})
 await button('展开源码面板').click()
 await ready()
 assert.match(await editor.inputValue(),/mindmap/)
 await page.reload();await ready()
 assert.equal(await w.count(),0)
 assert.match(await editor.inputValue(),/mindmap/)
})
