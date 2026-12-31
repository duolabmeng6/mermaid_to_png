import { saveSample } from './save-sample.mjs'
import assert from 'node:assert/strict'
import { launch, openStudio } from './launch.mjs'

const browser = await launch()
const key = 'mermaid-image-studio:documents:v1'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:5173'
const errors = []

async function checkPicker(fallback) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.on('pageerror', error => errors.push(error.message))
  if (fallback) await page.addInitScript(() => { delete HTMLElement.prototype.popover })
  const button = name => page.getByRole('button', { name, exact: true })
  const trigger = button('选择文档')
  const title = page.locator('.document-title input')
  const panel = page.getByRole('dialog', { name: '切换文档' })
  const search = panel.getByRole('combobox')
  const selected = panel.getByRole('option', { selected: true })
  const editor = page.locator('.code-input')
  const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key)
  const idle = () => page.locator('.document-bar[aria-busy=false]').waitFor()
  const loaded = () => page.locator('.save-status').filter({ hasText: '已保存' }).waitFor()
  const open = async () => {
    await trigger.click()
    await page.locator('.switch-search input:focus').waitFor()
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
    assert.equal(await search.inputValue(), '')
    const anchor = await page.locator('.document-picker').boundingBox()
    const box = await panel.boundingBox()
    assert.ok(Math.abs(box.x - anchor.x) <= 1 && box.y >= anchor.y + anchor.height)
    assert.ok(box.x + box.width <= 1280 && box.y + box.height <= 720)
  }
  const shot = async name => {
    if (process.env.SHOTS && !fallback) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
  }

  await openStudio(page, url)
  await saveSample(page)
  await loaded()
  // Pointer light-dismiss precedes click. A second press must close, not
  // immediately re-open the same menu, with and without native popovers.
  for (const control of [trigger, button('保存与同步'), page.getByRole('combobox', { name: '图表主题' })]) {
    await control.click()
    assert.equal(await control.getAttribute('aria-expanded'), 'true')
    await control.click()
    assert.equal(await control.getAttribute('aria-expanded'), 'false')
  }
  // Seed a large library in this disposable browser profile. The two similarly
  // named documents deliberately have different IDs and source text.
  await page.evaluate(key => {
    const base = JSON.parse(localStorage.getItem(key)).documents[0]
    const doc = i => ({
      ...base, id: 'd' + i, title: i === 0 ? '流程'.repeat(40) : i <= 2 ? 'Review' : '项目 ' + i,
      code: 'flowchart TD\nA --> N' + i, updatedAt: new Date(Date.now() - i * 60000).toISOString(),
    })
    const documents = Array.from({ length: 80 }, (_, i) => doc(i))
    localStorage.setItem(key, JSON.stringify({ version: 1, activeId: 'd79', documents, trash: [doc(80)] }))
  }, key)
  await page.reload()
  await loaded()
  await open()
  assert.equal(await selected.getAttribute('aria-setsize'), '80')
  assert.equal(await selected.getAttribute('aria-label'), '项目 79')
  assert.ok(await selected.evaluate(el => {
    const row = el.getBoundingClientRect()
    const list = el.closest('[role=group]').getBoundingClientRect()
    return row.top >= list.top - 1 && row.bottom <= list.bottom + 1
  }))
  await search.press('ArrowDown')
  await page.waitForFunction(() => document.querySelector('.choices .rows').scrollTop === 0)
  assert.ok(await panel.getByRole('listbox').evaluate(el => el.scrollWidth <= el.clientWidth))
  // Scrolling can unmount the highlighted option while search retains focus.
  // Enter must never open a document outside the visible group.
  const rows = panel.getByRole('group', { name: '本地文档' })
  const focusRow = () => search.evaluate(input => {
    const active = document.getElementById(input.getAttribute('aria-activedescendant'))
    if (!active?.classList.contains('highlighted')) return null
    const rect = active.getBoundingClientRect()
    const list = active.closest('[role=group]').getBoundingClientRect()
    return rect.top >= list.top - 1 && rect.bottom <= list.bottom + 1 ? active.getAttribute('aria-label') : null
  })
  await rows.evaluate(el => { el.scrollTop = 30 * 54 + 17 })
  await rows.getByRole('option', { name: '项目 31', exact: true }).waitFor()
  assert.equal(await focusRow(), '项目 31')
  await search.press('PageDown')
  assert.equal(await focusRow(), '项目 37')
  await search.press('PageUp')
  assert.equal(await focusRow(), '项目 31')
  await search.press('Enter')
  await panel.waitFor({ state: 'hidden' })
  await idle()
  assert.equal((await read()).activeId, 'd31')
  await open()
  await search.fill('项目 79')
  await search.press('Enter')
  await panel.waitFor({ state: 'hidden' })
  await idle()
  await open()
  await search.fill('没有这个名称')
  await panel.getByText('没有找到匹配的文档').waitFor()
  await search.press('Enter')
  await search.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  assert.equal(await trigger.evaluate(el => el === document.activeElement), true)
  assert.equal((await read()).activeId, 'd79')
  await trigger.press('ArrowDown')
  await page.locator('.switch-search input:focus').waitFor()
  await search.press('Shift+Tab')
  await panel.waitFor({ state: 'hidden' })
  assert.ok(await trigger.evaluate(el => el === document.activeElement))

  await title.fill('新标题')
  await open()
  await selected.filter({ hasText: '新标题' }).waitFor()
  await search.fill('  review ')
  assert.equal(await panel.getByRole('option').count(), 2)
  await search.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  assert.ok(await panel.isVisible())
  await search.press('ArrowDown')
  await search.press('Enter')
  await panel.waitFor({ state: 'hidden' })
  await idle()
  assert.equal((await read()).activeId, 'd2')
  assert.equal(await editor.inputValue(), 'flowchart TD\nA --> N2')
  await open()
  await editor.click({ position: { x: 20, y: 20 } })
  await panel.waitFor({ state: 'hidden' })
  await open()
  await search.fill('review')
  await panel.getByRole('option', { selected: false }).click()
  await idle()
  assert.equal((await read()).activeId, 'd1')
  assert.equal(await editor.inputValue(), 'flowchart TD\nA --> N1')
  if (fallback) return page.close()

  const manager = page.locator('.manager[open]')
  const prompt = page.locator('.action-dialog[open]')
  const before = await read()
  await button('管理文档').click()
  const list = manager.locator('.document-list')
  const previews = list.locator('.thumbnail .mini')
  await previews.first().locator('img').waitFor()
  // Keyboard overscan should not start SVG renders for every buffered row.
  assert.ok(await previews.count() < await list.locator('tbody tr').count())
  await list.evaluate(el => { el.scrollTop = el.scrollHeight })
  await list.locator('tr[aria-rowindex="81"] .mini img').waitFor()
  assert.equal(await list.locator('tr[aria-rowindex="2"] .mini').count(), 0)
  await manager.getByRole('searchbox').fill('项目 48')
  await list.getByAltText('项目 48缩略图').waitFor()
  assert.equal(await manager.locator('tbody tr').count(), 1)
  await button('清空本地文档').click()
  await prompt.getByText('80 份文档').waitFor()
  await prompt.getByText(/搜索结果之外/).waitFor()
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), '取消')
  await shot('confirm-clear')
  await page.keyboard.press('Escape')
  assert.deepEqual((await read()).documents, before.documents)
  await button('清空本地文档').click()
  await button('全部移到回收站').click()
  await manager.waitFor({ state: 'hidden' })
  await idle()
  const cleared = await read()
  assert.deepEqual(cleared.trash, [...before.trash, ...before.documents])
  assert.equal(cleared.documents.length, 1)
  assert.equal(await editor.inputValue(), '')
  await page.reload()
  await page.locator('.save-status').filter({ hasText: '空白画布' }).waitFor()
  assert.deepEqual(await read(), cleared)
  await open()
  await panel.getByText('开始绘图后自动保存').waitFor()
  await page.keyboard.press('Escape')
  await button('管理文档').click()
  await manager.getByText('还没有本地文档', { exact: true }).waitFor()
  assert.equal(await manager.getByText('保存示例到本地').count(), 0)
  await button('查看回收站').click()
  await manager.getByRole('searchbox').fill('新标题')
  await button('恢复').click()
  await idle()
  assert.equal((await read()).activeId, 'd79')
  assert.deepEqual((await read()).documents.map(d => d.id), ['d79'])
  assert.equal(await editor.inputValue(), 'flowchart TD\nA --> N79')
  // Popover support arrived before CSS anchor positioning. With a zoomed
  // desktop, horizontal scrolling and window resizes move the document field.
  await page.addInitScript(() => {
    const supports = CSS.supports.bind(CSS)
    CSS.supports = (...args) => !args.join('').includes('anchor(') && supports(...args)
  })
  await page.reload()
  await loaded()
  await open()
  const aligned = () => page.waitForFunction(() => {
    const anchor = document.querySelector('.document-picker').getBoundingClientRect()
    const menu = document.querySelector('.switch-panel')?.getBoundingClientRect()
    return menu && Math.abs(menu.left - anchor.left) <= 1 && menu.top >= anchor.bottom && menu.right <= innerWidth
  }, null, { timeout: 2500 })
  await page.setViewportSize({ width: 1920, height: 1080 })
  await aligned()
  await page.setViewportSize({ width: 960, height: 580 })
  await page.evaluate(() => window.scrollTo(150, 0))
  await page.waitForFunction(() => window.scrollX >= 145)
  await aligned()
  assert.ok(await search.evaluate(input => document.activeElement === input))
  await page.setViewportSize({ width: 640, height: 360 })
  await aligned()
  assert.ok((await panel.locator('.rows').first().boundingBox()).height >= 54)
  await page.close()
}

try {
  await checkPicker(false)
  await checkPicker(true)
  assert.deepEqual(errors, [])
  console.log('Document picker, keyboard, duplicate titles, large library, clear and restore OK')
} finally {
  await browser.close()
}
