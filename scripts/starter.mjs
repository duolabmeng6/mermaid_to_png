import {studio} from './studio.mjs'
import assert from 'node:assert/strict'
await studio(async({page,editor,button,ready})=>{
 await ready()
 assert.equal(await page.evaluate(()=>localStorage.getItem('mermaid-image-studio:documents:v1')),null)
 const before=await editor.inputValue()
 await button('画流程图').click()
 const field=page.getByLabel('第一个节点名称')
 const title=page.getByLabel('流程图文档名称')
 await field.fill('提交申请')
 await field.press('Tab')
 assert.ok(await title.evaluate(el => document.activeElement === el))
 assert.equal(await title.inputValue(),'提交申请流程图')
 await title.fill('内部申请')
 await field.fill('发起报销')
 assert.equal(await title.inputValue(),'内部申请')
 await button('恢复自动命名').click()
 assert.equal(await title.inputValue(),'报销流程图')
 await title.press('Escape')
 assert.ok(await button('画流程图').evaluate(el => document.activeElement === el))
 assert.equal(await page.evaluate(()=>localStorage.getItem('mermaid-image-studio:documents:v1')),null)
 await button('画流程图').click()
 await field.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })
 assert.ok(await field.isVisible())
 await field.press('Escape')
 assert.equal(await editor.inputValue(),before)
 await button('画流程图').click()
 await field.fill('报销申请')
 await field.press('Enter')
 await button('展开源码面板').click()
 await ready()
 await page.locator('.diagram').getByText('报销申请').first().waitFor()
 await page.waitForFunction(()=>document.querySelector('.document-title input').value==='报销流程图')
 const [download]=await Promise.all([page.waitForEvent('download'),button('导出 SVG').click()])
 assert.equal(download.suggestedFilename(),'报销流程图.svg')
 await button('管理文档').click()
 assert.equal(await page.locator('.doc-info').count(),1)
 await page.reload()
 await ready()
 assert.match(await editor.inputValue(),/报销申请/)
})

await studio(async ({ page, button, node, shot }) => {
  const create = async name => {
    await button('新建文档').click()
    if (name) await page.locator('.action-dialog[open] .name-field input').fill(name)
    await button('创建并打开').click()
    await button('画第一个节点').click()
    await page.getByLabel('节点名称', { exact: true }).fill('提交报销申请')
  }
  const title = page.locator('.document-title input')
  const option = page.getByRole('checkbox', { name: /同时将文档命名为/ })
  const canvas = page.getByRole('checkbox', { name: '创建后只看画布' })
  await create()
  assert.equal(await option.isChecked(), false)
  assert.equal(await canvas.isChecked(), false)
  await canvas.check()
  await option.check()
  await button('取消创建节点').click()
  await button('画第一个节点').click()
  assert.equal(await option.isChecked(), false)
  assert.equal(await canvas.isChecked(), false)
  await page.getByLabel('节点名称', { exact: true }).fill('提交报销申请')
  await option.check()
  await canvas.check()
  await shot('opt-in-name')
  // Rendering the node and committing the title are independent. Hold a
  // real competing write lock until the node appears to exercise both orders.
  await page.evaluate(() => {
    if (!navigator.locks) return
    return new Promise((ready, reject) => {
      navigator.locks.request('mermaid-image-studio:documents:v1', () => new Promise(release => {
        window.releaseTitleLock = release
        ready()
      })).catch(reject)
    })
  })
  try {
    await option.press('Enter')
    await node('newNode1').waitFor()
  } finally {
    await page.evaluate(() => window.releaseTitleLock?.())
  }
  await page.locator('.document-bar[aria-busy="false"]').waitFor()
  await button('展开源码面板').waitFor()
  await node('newNode1').and(page.locator(':focus')).waitFor()
  assert.equal(await title.inputValue(), '报销流程图')
  await page.reload()
  await node('newNode1').waitFor()
  await button('展开源码面板').waitFor()
  assert.equal(await title.inputValue(), '报销流程图')
  await create()
  assert.equal(await canvas.isChecked(), false)
  await page.getByText('同时将文档命名为「报销流程图 2」').waitFor()
  await button('创建').click()
  await node('newNode1').waitFor()
  assert.ok(await page.locator('.code-input').isVisible())
  assert.equal(await title.inputValue(), '未命名文档')
  await create('采购部 12 月')
  assert.equal(await option.count(), 0)
  await button('创建').click()
  await node('newNode1').waitFor()
  assert.equal(await title.inputValue(), '采购部 12 月')
})

await studio(async ({ page, button, shot }) => {
  const help = button('帮助')
  await help.click()
  const field = page.getByLabel('搜索帮助')
  await field.and(page.locator(':focus')).waitFor()
  const panel = page.locator('.shortcut-help__panel')
  const box = await panel.boundingBox()
  const start = await button('画流程图').boundingBox()
  assert.ok(box.x > start.x + start.width && box.x + box.width <= 1280)
  await field.fill('报销 重新提交')
  await panel.getByText('从零画报销审批，驳回后重新提交').click()
  const steps = panel.locator('.guides li')
  assert.equal(await steps.count(), 6)
  assert.match(await steps.last().innerText(), /7 个节点、7 条连线/)
  assert.match(await panel.innerText(), /虚线连回/)
  await shot('help-expense')
  const keys = button('快捷键')
  const guide = panel.locator('.guides')
  const words = await field.inputValue()
  const scrolled = await guide.evaluate(el => {
    const viewport = el.parentElement
    viewport.scrollTop = 30
    return viewport.scrollTop
  })
  await keys.click()
  await panel.locator('kbd').first().waitFor({ timeout: 2500 })
  assert.ok(!await field.isVisible())
  const last = panel.locator('dd').last()
  const inView = el => {
    const box = el.closest('.shortcut-help__panel').getBoundingClientRect()
    const row = el.getBoundingClientRect()
    return row.top >= box.top && row.bottom <= box.bottom
  }
  assert.ok(await last.evaluate(inView))
  await help.click()
  await field.and(page.locator(':focus')).waitFor()
  assert.equal(await field.inputValue(), words)
  assert.equal(await steps.count(), 6)
  assert.equal(await guide.evaluate(el => el.parentElement.scrollTop), scrolled)
  await keys.click()
  await keys.click()
  await panel.waitFor({ state: 'hidden' })
  await keys.press('Enter')
  await panel.locator('kbd').first().waitFor()
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  assert.ok(await keys.evaluate(el => el === document.activeElement))
  await help.click()
  await field.and(page.locator(':focus')).waitFor()
  for (const [query, expected] of [
    ['演练 回放', '未走分支'],
    ['AI 对比图形', '生成修改预览'],
    ['excel 截图', '试用报销示例'],
    ['ppt word', '分享与交付'],
    ['子流程', '返回上级'],
  ]) {
    await field.fill(query)
    // A second relevant guide (e.g. cross-computer migration) can also
    // mention the term. Open the guide that contains the expected steps.
    const guide = panel.locator('.guides details').filter({ hasText: expected })
    await guide.locator('summary').click()
    assert.ok((await guide.innerText()).includes(expected))
    if (query === '演练 回放') await shot('help-walk')
  }
  for (const [query, title, expected] of [
    ['怎么做子流程', '新建子流程', '子流程与关联文档'],
    ['导出PPT', 'PPT', '分享与交付'],
  ]) {
    await field.fill(query)
    const guide = panel.locator('.guides details').first()
    assert.match(await guide.locator('summary').innerText(), new RegExp(title))
    if (!await guide.evaluate(el => el.open)) await guide.locator('summary').click()
    assert.ok((await guide.innerText()).includes(expected))
    await shot(query.includes('PPT') ? 'help-slide' : 'help-subflow')
  }
  await field.fill('不存在的问法xyz')
  await panel.getByText(/没有匹配的问题/).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await field.inputValue(), '')
  await panel.getByText('从零画报销审批，驳回后重新提交').waitFor()
  const articles = panel.locator('.help-articles')
  await articles.evaluate(el => { el.scrollTop = el.scrollHeight })
  assert.ok(await field.evaluate(inView))
  await page.keyboard.insertText('驳回')
  await page.waitForFunction(() => document.querySelector('.help-articles').scrollTop === 0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  await button('画流程图').click()
  await page.getByLabel('第一个节点名称').waitFor()
})
