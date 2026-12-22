import {studio} from './scripts/studio.mjs'
import assert from 'node:assert/strict'
await studio(async({page,button,editor,ready})=>{
 for (const [text,kind] of [['提交申请 → 主管审批 → 财务打款','文字流程图'],['周末计划\n  周六\n    爬山\n  周日\n    买菜','大纲脑图']]) {
 await editor.fill(text)
 await button('预览'+kind).click()
 await page.locator('.source-dialog img').evaluate(img=>img.decode())
 assert.equal(await editor.inputValue(),text)
 await button('另存为本地文档').click()
 await page.locator('.source-dialog').waitFor({state:'hidden'})
 await ready()
 assert.match(await editor.inputValue(),/flowchart|mindmap/)
 }
})
