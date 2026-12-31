import { readFile } from 'node:fs/promises'
import { downloadFrom, reloadSaved, studio } from './studio.mjs'
import assert from 'node:assert/strict'
await studio(async ({ page, button, ready, shot }) => {
  await ready()
  const local = () => page.evaluate(() => JSON.parse(localStorage.getItem('mermaid-image-studio:documents:v1')))
  await button('选择文档').click()
  const picker = page.locator('.switch-panel')
  await picker.getByText('首页示例修改后自动保存').waitFor()
  assert.equal(await picker.getByRole('option').count(), 0)
  await page.keyboard.press('Escape')
  await button('管理文档').click()
  const manager = page.locator('.manager[open]')
  const action = name => manager.getByRole('button', { name, exact:true })
  const empty = manager.getByText('还没有本地文档')
  await empty.waitFor()
  assert.ok(await action('清空本地文档').isDisabled())
  assert.ok(await action('导出全部文档').isDisabled())
  assert.ok(await action('导入全部文档').isEnabled())
  await shot('empty-library')
  await action('系统设置').click()
  const settings = page.locator('.system-settings[open]')
  await settings.getByText('共 0 份').waitFor()
  await settings.getByText(/约 0 B/).waitFor()
  assert.ok(await settings.getByRole('button', {name:'导出全部文档'}).isDisabled())
  await page.keyboard.press('Escape')
  await settings.waitFor({ state:'hidden' })
  assert.equal(await local(), null)
  await action('保存示例到本地').press('Enter')
  await manager.locator('tbody tr').waitFor()
  await manager.getByAltText('我的图表缩略图').waitFor()
  assert.equal((await local()).documents.length, 1)
  assert.ok(await action('导出全部文档').isEnabled())
  await shot('saved-sample')
  await page.keyboard.press('Escape')
  await page.locator('.welcome').waitFor({state:'hidden'})
  await page.reload()
  await ready()
  await button('选择文档').click()
  await picker.getByRole('option').waitFor()
  assert.equal(await picker.getByRole('option').count(), 1)
  console.log('First visit · zero documents and no storage write until explicit save, one after reload')
})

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
    const file = await downloadFrom(button(png ? '下载可编辑 PNG' : '下载交互 HTML'))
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

// A saved diagram should never mount a placeholder document or the blank
// editor on its way to becoming interactive.
await studio(async ({ page, editor, load, node }) => {
  const reimbursement = 'flowchart TD\nMine[我的报销单] --> Paid[财务打款]'
  await load(reimbursement)
  await page.addInitScript(() => {
    const original = Storage.prototype.getItem
    window.libraryReads = 0
    window.blankShown = false
    new MutationObserver(records => {
      for (const record of records) for (const el of record.addedNodes) {
        if (el instanceof Element && (el.matches('.empty-state.starter') || el.querySelector('.empty-state.starter')))
          window.blankShown = true
      }
    }).observe(document, { childList: true, subtree: true })
    Storage.prototype.getItem = function (key) {
      if (key === 'mermaid-image-studio:documents:v1') window.libraryReads++
      return original.call(this, key)
    }
  })
  await reloadSaved(page, reimbursement)
  await node('Mine').waitFor()
  assert.equal(await editor.inputValue(), reimbursement)
  assert.equal(await page.evaluate(() => window.libraryReads), 1)
  assert.equal(await page.evaluate(() => window.blankShown), false)
  await node('Paid').dblclick()
  await page.locator('.inline-node-editor').fill('出纳付款')
  await page.keyboard.press('Enter')
  await node('Paid').filter({hasText:'出纳付款'}).waitFor()
  await page.keyboard.press('Control+z')
  await node('Paid').filter({hasText:'财务打款'}).waitFor()
  assert.equal(await editor.inputValue(), reimbursement)
})
