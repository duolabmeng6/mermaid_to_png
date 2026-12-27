import { readFile } from 'node:fs/promises'
import {studio} from './studio.mjs'
import assert from 'node:assert/strict'
await studio(async({page,button,ready,editor})=>{
 await ready()
 const w=page.locator('.welcome')
 await w.waitFor()
 // Keep closed panels off the first paint. The first open still needs native focus and Escape.
 assert.equal(await page.locator('.action-dialog, .png-preview-dialog, .appearance-dialog, .export-title, .shortcut-help__panel kbd').count(),0)
 const create=button('新建文档')
 await create.press("Enter")
 const prompt=page.locator('.action-dialog')
 await prompt.locator('input:focus').waitFor()
 await page.keyboard.press('Escape')
 await prompt.waitFor({state:'detached'})
 assert.ok(await create.evaluate(el=>el===document.activeElement))
 await button('挑选模板').click()
 await page.locator('dialog[open]').waitFor()
 await page.keyboard.press('Escape')
 await button('画思维导图').click()
 await w.waitFor({state:'hidden'})
 await button('展开源码面板').click()
 await ready()
 assert.match(await editor.inputValue(),/mindmap/)
 const stored = await page.evaluate(()=>JSON.parse(localStorage.getItem("mermaid-image-studio:documents:v1")))
 assert.match(stored.documents[0].code,/mindmap/)
 await page.reload();await ready()
 assert.equal(await w.count(),0)
 assert.match(await editor.inputValue(),/mindmap/)
})

await studio(async ({ page, load, button }) => {
  const source = 'flowchart TD\nA[报销申请] --> B[付款]'
  await load(source)
  for (const png of [true, false]) {
    await button(png ? '导出 PNG' : '分享与交付').click()
    await page.locator('dialog[open]').getByLabel('包含可编辑源码').check()
    const [file] = await Promise.all([page.waitForEvent('download'), button(png ? '下载可编辑 PNG' : '下载交互 HTML').click()])
    const fresh = await page.context().browser().newPage({ viewport: { width:1280, height:720 } })
    try {
      fresh.setDefaultTimeout(14000)
      await fresh.goto(page.url())
      const [picker] = await Promise.all([fresh.waitForEvent('filechooser'), fresh.getByRole('button', {name:'导入文件', exact:true}).click()])
      await picker.setFiles({ name: file.suggestedFilename(), mimeType: png ? 'image/png' : 'text/html', buffer: await readFile(await file.path()) })
      await fresh.waitForFunction(source => document.querySelector('.code-input')?.value.includes(source), source)
      await fresh.reload()
      await fresh.locator('.render-status.is-valid').waitFor()
      const rows = await fresh.evaluate(() => JSON.parse(localStorage.getItem('mermaid-image-studio:documents:v1')).documents)
      assert.equal(rows.length, 1)
      assert.equal(rows[0].code.trim(), source)
      await fresh.getByRole('button', {name:'管理文档', exact:true}).click()
      const manager = fresh.locator('.manager[open]')
      await manager.locator('tbody tr').first().waitFor()
      assert.equal(await manager.locator('tbody tr').count(), 1)
      if (process.env.SHOTS) await fresh.screenshot({ path: process.env.SHOTS + '/import-' + (png ? 'png' : 'html') + '.png' })
    } finally { await fresh.close() }
    await page.keyboard.press('Escape')
  }
  console.log('First file · editable PNG and HTML each load in a clean browser with no leftover sample after reload')
})
