import { downloadFrom } from './studio.mjs'
import { saveSample } from './save-sample.mjs'
import { pick } from './picker.mjs'
import { launch, openStudio } from './launch.mjs'
import * as fc from 'fast-check'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const browser = await launch()
const errors = []
const viewport = { width: 1280, height: 720 }
const docsKey = 'mermaid-image-studio:documents:v1'
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const library = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), docsKey)
const initial = async (page) => {
  page.on('pageerror', (e) => errors.push(e.message))
  await openStudio(page)
  await saveSample(page)
  await page.locator('.code-input').waitFor()
  await page.waitForFunction(() => document.querySelector('.document-title input')?.value)
}
try {
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  await initial(page)
  const editor = page.locator('.code-input')
  const name = page.locator('.document-picker input[aria-label="文档名称"]')
  const manager = page.locator('.manager[open]')
  const prompt = page.locator('.action-dialog[open]')
  const idle = (tab = page) => tab.locator('.document-bar[aria-busy="false"]').waitFor()
  const clickAction = async (target) => {
    await target.click()
    await idle()
  }
  const confirm = (label) => clickAction(button(prompt, label))
  const manage = () => button(page, '管理文档').click()
  const search = manager.getByRole('searchbox')
  const rows = manager.locator('tbody tr')
  const row = (title) => rows.filter({ has: button(page, title) })
  const act = async (title, action) => {
    if (action !== '恢复') await button(row(title), '更多操作').click()
    await clickAction(button(row(title), action))
  }
  const trash = () => manager.getByRole('button', { name: /^回收站/ }).click()
  const escape = () => page.keyboard.press('Escape')
  const loaded = () => page.locator('.render-status.is-valid').waitFor()
  const saved = () => page.locator('.save-status').filter({ hasText: '已保存' }).waitFor()
  const shot = async (name) => {
    console.log(name)
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
  }
  const download = async (target) => {
    const file = await downloadFrom(target)
    return JSON.parse(await readFile(await file.path(), 'utf8'))
  }
  const checkDialog = async (dialog) => {
    const rect = await dialog.boundingBox()
    const size = page.viewportSize()
    assert.ok(
      rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= size.width && rect.y + rect.height <= size.height,
    )
    assert.deepEqual(
      await dialog.evaluate((el) =>
        [...el.querySelectorAll('table, .row-actions, .document-list, .filters, header, footer')]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.className),
      ),
      [],
    )
  }
  await loaded()
  const original = await editor.inputValue()
  const initialTitle = await name.inputValue()
  await name.fill('放弃改名')
  await name.press('Escape')
  assert.equal(await name.inputValue(), initialTitle)
  await name.fill('项目 10')
  // Blurring the edited title must not swallow the manager click.
  await manage()
  await idle()
  await row('项目 10').waitFor()
  assert.equal(await rows.count(), 1)
  await button(manager, '新建文档').click()
  const options = prompt.locator('input[name=template]')
  const hidden = await options.first().boundingBox()
  assert.ok(hidden && hidden.height <= 1, 'the text field minimum height must not affect hidden template controls')
  await options.first().press('ArrowRight')
  assert.ok(await options.nth(1).isChecked())
  await options.nth(1).press('ArrowLeft')
  assert.ok(await options.first().isChecked())
  const field = prompt.getByLabel('文档名称')
  await field.fill('    ')
  await confirm('创建并打开')
  assert.equal(await field.getAttribute('aria-invalid'), 'true')
  await field.fill('项目 2')
  await shot('document-new')
  await confirm('创建并打开')
  assert.equal(await editor.inputValue(), '')
  assert.equal(await name.inputValue(), '项目 2')
  const code = 'flowchart TD\n A["搜我 Budget-2026"] --> B[乙]'
  await editor.fill(code)
  await pick(page.getByLabel('图表主题', { exact: true }), 'dark')
  await manage()
  await search.fill('项目')
  await search.press('Enter')
  assert.equal(await rows.count(), 2)
  await button(manager, '仅本地').click()
  await page.keyboard.press('Control+f')
  assert.deepEqual(await search.evaluate(s => [s === document.activeElement, s.selectionStart, s.selectionEnd]), [true, 0, 2])
  await page.keyboard.insertText('收到需求')
  assert.equal(await rows.count(), 1)
  await search.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await search.dispatchEvent('keydown', { key: 'Enter', repeat: true })
  assert.ok(await manager.isVisible())
  await search.press('Enter')
  await manager.waitFor({ state: 'hidden' })
  assert.equal(await name.inputValue(), '项目 10')
  assert.equal(await editor.inputValue(), original)
  await manage()
  await search.fill('budget-2026')
  assert.equal(await rows.count(), 1)
  await search.press('Enter')
  await manager.waitFor({ state: 'hidden' })
  assert.equal(await name.inputValue(), '项目 2')
  await manage()
  await search.fill('budget-2026')
  await button(manager, '项目 2').click()
  const drawing = prompt.getByRole('region', { name: '文档图表预览' })
  await drawing.locator('img').waitFor()
  assert.equal(await prompt.locator('pre').isVisible(), false)
  await button(prompt, '源码').click()
  assert.ok(await prompt.locator('pre').isVisible())
  assert.equal(await prompt.locator('pre').textContent(), code)
  await shot('document-details')
  await escape()
  // HTMLDialogElement queues close. Closing and immediately opening a
  // different row may deliver the first event to a new view of the dialog.
  await fc.assert(
    fc.asyncProperty(fc.boolean(), fc.integer({ min: 1, max: 4 }), async (first, count) => {
      await manager.evaluate(async (d) => {
        d.close()
        document.querySelector('.document-bar > button.manage').click()
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      })
      assert.equal(await rows.count(), 2)
      const choices = ['项目 10', '项目 2']
      let current = Number(first)
      await button(manager, choices[current]).click()
      for (let i = 0; i < count; i++) {
        current = 1 - current
        await prompt.evaluate(async (d, title) => {
          d.close()
          Array.from(document.querySelectorAll('.manager .doc-name button'))
            .find((b) => b.textContent.trim() === title)
            .click()
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        }, choices[current])
        assert.equal(await prompt.locator('pre').textContent(), current ? code : original)
      }
      await escape()
    }),
    { seed: 9276, numRuns: 5, endOnFailure: true },
  )
  await search.fill('不存在')
  await manager.getByText('没有找到匹配的文档').waitFor()
  await button(manager, '清除搜索').click()
  await button(manager, '文档名称').click()
  const names = () => manager.locator('.doc-name button').allTextContents()
  assert.deepEqual(await names(), ['项目 2', '项目 10'])
  await button(manager, '文档名称').click()
  assert.deepEqual(await names(), ['项目 10', '项目 2'])
  await search.fill('收到需求')
  await act('项目 10', '重命名')
  await field.fill('项目预算')
  await confirm('保存')
  assert.equal(await search.inputValue(), '收到需求')
  await row('项目预算').locator('.doc-name button:focus').waitFor()
  await search.fill('项目预算')
  await act('项目预算', '重命名')
  await field.fill('初始流程图')
  await confirm('保存')
  assert.equal(await name.inputValue(), '项目 2')
  assert.equal(await search.inputValue(), '项目预算')
  assert.equal(await rows.count(), 0)
  await button(manager, '定位文档').click()
  await row('初始流程图').locator('.doc-name button:focus').waitFor()
  assert.equal(await search.inputValue(), '')
  const more = button(row('初始流程图'), '更多操作')
  await more.press('ArrowDown')
  const actions = row('初始流程图').locator('.file-actions button:enabled')
  await actions.first().waitFor()
  for (const [key, at] of [['End',-1], ['ArrowDown',0], ['ArrowUp',-1], ['Home',0]]) {
    await page.keyboard.press(key)
    assert.ok(await actions.nth(at).evaluate(el => el === document.activeElement))
  }
  const exported = await download(button(row('初始流程图'), '导出'))
  assert.equal(exported.code, original)
  assert.equal(exported.settings.theme, 'indigo')
  await act('初始流程图', '删除本地文档')
  assert.equal(await prompt.evaluate((el) => document.activeElement.textContent.trim()), '取消')
  await escape()
  assert.equal(await rows.count(), 2)
  await act('初始流程图', '删除本地文档')
  await confirm('移到回收站')
  await manager.getByText('已移到回收站', { exact: true }).waitFor()
  assert.equal(await editor.inputValue(), code)
  await trash()
  await search.fill('收到需求')
  assert.equal(await rows.count(), 1)
  await shot('document-trash')
  await row('初始流程图').locator('.mini img').click()
  await drawing.locator('img').waitFor()
  assert.equal(await prompt.locator('pre').isVisible(), false)
  await button(prompt, '返回列表').click()
  assert.equal(await rows.count(), 1)
  assert.equal(await name.inputValue(), '项目 2')
  assert.equal(await editor.inputValue(), code)
  await search.press('Enter')
  await drawing.locator('img').waitFor()
  assert.equal(await editor.inputValue(), code)
  await confirm('恢复并打开')
  assert.equal(await editor.inputValue(), original)
  await manage()
  await act('项目 2', '复制')
  assert.equal(await name.inputValue(), '项目 2 副本')
  assert.equal(await editor.inputValue(), code)
  assert.equal(await page.getByLabel('图表主题', { exact: true }).getAttribute('value'), 'dark')
  await manage()
  await act('项目 2 副本', '复制')
  assert.equal(await name.inputValue(), '项目 2 副本 2')
  await manage()
  await act('项目 2 副本', '删除本地文档')
  await confirm('移到回收站')
  await trash()
  const purged = (await library(page)).trash[0].id
  await act('项目 2 副本', '永久删除')
  await confirm('永久删除')
  await manager.getByText('回收站为空', { exact: true }).waitFor()
  await escape()
  assert.equal((await library(page)).trash.length, 0)
  assert.ok(
    !(await page.evaluate(
      ([key, id]) => localStorage.getItem(key + ':backup').includes(id),
      [docsKey, purged],
    )),
  )

  for (const [template, expected] of Object.entries({
    流程图: 'flowchart',
    脑图: 'mindmap',
    时序图: 'sequenceDiagram',
    类图: 'classDiagram',
    甘特图: 'gantt',
  })) {
    await button(page, '新建文档').click()
    await field.fill(template + '样例')
    await prompt.getByText(template, { exact: true }).click()
    await confirm('创建并打开')
    await loaded()
    assert.ok((await editor.inputValue()).includes(expected))
  }
  await manage()
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height })
    await checkDialog(manager)
    await shot('documents' + width)
  }
  await page.setViewportSize(viewport)
  await act('类图样例', '删除本地文档')
  await confirm('移到回收站')
  await act('甘特图样例', '删除本地文档')
  await confirm('移到回收站')
  await trash()
  assert.equal(await rows.count(), 2)
  await act('类图样例', '恢复')
  assert.equal(await name.inputValue(), '类图样例')
  await manage()
  await trash()
  await button(manager, '清空回收站').click()
  await confirm('清空回收站')
  assert.deepEqual(
    await page.evaluate((key) => JSON.parse(localStorage.getItem(key + ':backup')).trash, docsKey),
    [],
  )
  await escape()
  await page.reload()
  await loaded()
  assert.equal(await name.inputValue(), '类图样例')
  await manage()
  assert.equal(await rows.count(), 7)
  await act('项目 2', '打开')
  assert.equal(await editor.inputValue(), code)
  const modified = code.replace('Budget', '最新')
  await editor.fill(modified)
  await saved()
  assert.equal(await button(page, '恢复备份').count(), 0)
  await page.reload()
  await loaded()
  assert.equal(await name.inputValue(), '项目 2')
  assert.equal(await editor.inputValue(), modified)
  await manage()
  const file = page.locator('.document-bar input[type=file]')
  await file.setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('bad') })
  await manager.getByText(/文件不是有效 JSON/).waitFor()
  assert.equal(await rows.count(), 7)
  await file.setInputFiles({
    name: 'doc.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(exported)),
  })
  await confirm('另存副本')
  await manager.waitFor({ state: 'hidden' })
  assert.equal(await editor.inputValue(), original)
  assert.equal((await library(page)).documents.length, 8)
  await shot('document-imported')

  // Preview the selected diagram only. Paging and reading the original
  // Markdown should not change the document, even with thumbnails disabled.
  const multi = await browser.newPage({ viewport })
  await initial(multi)
  const directions = ['TD', 'LR', 'RL', 'BT']
  const branches = Array.from({ length: 10 }, (_, i) =>
    `A[申请] --> B${i}[分部${i}] --> C${i}[复核] --> D${i}[审批] --> E${i}[财务] --> F[付款]`)
  const markdown = directions.flatMap(dir =>
    ['# 报销审批 ' + dir, '~~~mermaid', '%% 分部并行审批', 'flowchart ' + dir, ...branches, '~~~']).join('\n')
  await multi.locator('.document-bar input[type=file]').setInputFiles({
    name: '报销附件.md', mimeType: 'text/markdown', buffer: Buffer.from(markdown),
  })
  await multi.waitForFunction(() => document.querySelector('.document-title input')?.value === '报销附件')
  await button(multi, '管理文档').click()
  const dialogList = multi.locator('.manager[open]')
  const thumbnails = dialogList.getByLabel('显示缩略图')
  const size = await thumbnails.boundingBox()
  assert.ok(size && size.width === size.height && size.width >= 15, 'native checkbox keeps square bounds')
  assert.ok(await thumbnails.isChecked())
  await dialogList.getByLabel('搜索文档名称或源码').press('Tab')
  await multi.keyboard.press('Space')
  assert.ok(!await thumbnails.isChecked())
  assert.ok(await thumbnails.evaluate(el => document.activeElement === el && getComputedStyle(el).outlineStyle !== 'none'))
  await button(dialogList, '报销附件').click()
  const viewer = multi.locator('.action-dialog[open]')
  const paper = viewer.getByRole('region', { name: '文档图表预览' })
  for (const [i, dir] of directions.entries()) {
    if (i) await button(viewer, '下一张图').click()
    await viewer.getByRole('img', { name: new RegExp('第 ' + (i + 1) + ' 张图') }).evaluate(img => img.decode())
    await button(viewer, '放大预览').click()
    const { w, h, x, y, width, height } = await paper.evaluate(el => {
      const image = el.querySelector('img')
      return { w: image.width / image.naturalWidth, h: image.height / image.naturalHeight,
        x: el.scrollLeft, y: el.scrollTop, width: el.scrollWidth - el.clientWidth, height: el.scrollHeight - el.clientHeight }
    })
    assert.ok(w >= 0.99 && h >= 0.99, dir + ' must be legible at full size')
    assert.ok(Math.abs(x - width * (dir === 'LR' ? 0 : dir === 'RL' ? 1 : 0.5)) <= 1, dir + ' horizontal start')
    assert.ok(Math.abs(y - height * (dir === 'TD' ? 0 : dir === 'BT' ? 1 : 0.5)) <= 1, dir + ' vertical start')
  }
  assert.ok(await button(viewer, '下一张图').isDisabled())
  await button(viewer, '源码').click()
  assert.equal(await viewer.getByLabel('文档源码').textContent(), markdown)
  await button(viewer, '图表').click()
  for (let n = 1; n < directions.length; n++) await button(viewer, '上一张图').click()
  await viewer.getByRole('img', { name: /第 1 张图/ }).waitFor()
  await button(viewer, '返回列表').click()
  assert.equal(await multi.locator('.code-input').inputValue(), markdown)
  await multi.close()

  // Separate tab, same isolated storage. Save immediately in the second tab.
  const second = await context.newPage()
  await initial(second)
  const remote = second.locator('.document-picker input[aria-label="文档名称"]')
  await remote.fill('远端改名')
  await editor.fill('flowchart LR\n newerLocal --> B')
  await remote.press('Enter')
  await page.locator('.save-status').filter({ hasText: '其他标签页' }).waitFor()
  const local = await download(button(page, '导出当前文档'))
  assert.ok(local.code.includes('newerLocal'))
  const stored = await library(page)
  const latest = stored.documents.find((doc) => doc.id === stored.activeId)
  assert.equal(latest.title, '远端改名')
  assert.equal(latest.code, original)
  await shot('document-conflict')
  await button(page, '新建文档').click()
  await confirm('创建并打开')
  await prompt.getByRole('alert').filter({ hasText: '其他标签页' }).waitFor()
  assert.equal(await editor.inputValue(), local.code)
  assert.deepEqual(await library(page), stored)
  await escape()
  await manage()
  await button(manager, '清空本地文档').click()
  await confirm('全部移到回收站')
  await prompt.getByRole('alert').filter({ hasText: '其他标签页' }).waitFor()
  assert.deepEqual(await library(page), stored)
  assert.equal(await editor.inputValue(), local.code)
  await escape()
  await escape()
  await second.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Full', 'QuotaExceededError')
    }
  })
  await button(second, '管理文档').click()
  await button(second.locator('.manager[open]'), '新建文档').click()
  const dialog = second.locator('.action-dialog[open]')
  await button(dialog, '创建并打开').click()
  await dialog.getByRole('alert').filter({ hasText: '本地保存失败' }).waitFor()
  assert.deepEqual(await library(second), stored)
  // A queued writer must recheck the current document after acquiring the lock.
  const race = await browser.newContext({ viewport })
  const tabs = [await race.newPage(), await race.newPage()]
  await initial(tabs[0])
  await tabs[0].locator('.save-status').filter({ hasText: '已保存' }).waitFor()
  await initial(tabs[1])
  const originalLibrary = await library(tabs[0])
  await tabs[0].evaluate(() => {
    const request = navigator.locks.request.bind(navigator.locks)
    navigator.locks.request = (key, options, action) =>
      request(key, options, async (lock) => {
        await new Promise((resolve) => {
          window.releaseWrite = resolve
        })
        return action(lock)
      })
  })
  async function renameTab(i) {
    const title = tabs[i].locator('.document-bar input[aria-label="文档名称"]')
    await title.fill('并发写入' + i)
    await title.press('Enter')
  }
  await renameTab(0)
  await tabs[0].waitForFunction(() => !!window.releaseWrite)
  try {
    await renameTab(1)
    await tabs[1].locator('.document-bar[aria-busy="true"]').waitFor()
    assert.deepEqual(await library(tabs[0]), originalLibrary)
  } finally {
    await tabs[0].evaluate(() => window.releaseWrite())
  }
  await Promise.all(tabs.map(idle))
  await tabs[1].locator('.save-status').filter({ hasText: '其他标签页' }).waitFor()
  const statuses = await Promise.all(tabs.map((tab) => tab.locator('.save-status').textContent()))
  assert.equal(statuses.filter((value) => value.includes('其他标签页')).length, 1)
  const winner = statuses.findIndex((value) => value.includes('已保存'))
  assert.equal((await library(tabs[0])).documents[0].title, '并发写入' + winner)
  assert.deepEqual(
    await tabs[0].evaluate((key) => JSON.parse(localStorage.getItem(key + ':backup')), docsKey),
    originalLibrary,
  )
  await race.close()

  // A > 2.5 MiB UTF-16 document plus its old version exceeds Chrome's normal
  // localStorage quota. Run in a fresh profile and check recovery end to end.
  const large = await browser.newContext({ viewport })
  const tab = await large.newPage()
  await initial(tab)
  const huge = '~~~mermaid\nflowchart TD\nA-->B\n~~~\n' + '本地设计内容'.repeat(460000)
  await tab.locator('.document-bar > input[type=file]').setInputFiles({
    name: 'quota.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...exported, title: '长文档', code: huge })),
  })
  await tab.waitForFunction(() => document.querySelector('.document-title input')?.value === '长文档')
  const title = tab.getByRole('textbox', { name: '文档名称', exact: true })
  const change = async (name) => {
    await title.fill(name)
    await title.press('Enter')
    await idle(tab)
    assert.equal((await library(tab)).documents[1].title, name)
  }
  await change('长文档已改名')
  await tab.evaluate((key) => localStorage.setItem(key, '{broken'), docsKey)
  await tab.reload()
  await tab.locator('.save-status').filter({ hasText: '已从上一次有效备份恢复' }).waitFor()
  assert.equal(await title.inputValue(), '长文档')
  assert.ok((await tab.locator('.code-input').inputValue()) === huge)
  await change('恢复后可保存')
  assert.ok((await library(tab)).documents[1].code === huge)
  await large.close()
  assert.deepEqual(errors, [])
  console.log('Documents OK')
} finally {
  await browser.close()
}
