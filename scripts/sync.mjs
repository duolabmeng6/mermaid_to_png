import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { launch } from './launch.mjs'
import { pick } from './picker.mjs'
import { app, base, calls, files, options, password, server, store, username } from './dav-fixture.mjs'

const browser = await launch()
const errors = []
const title = '订单退款'
const filename = title + '.mermaid-studio.json'
const initial = 'flowchart TD\n  A[提交申请] --> B[客服审核]\n  B --> C[原路退款]'
const next = initial.replace('B --> C', 'B --> D[主管审核]\n  D --> C')
const puts = () => calls.filter(m => m === 'PUT').length
const serverDoc = () => JSON.parse(files.get(filename).source)
const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
}
function pauseNext(kind) {
  let release, entered
  const reached = new Promise(resolve => { entered = resolve })
  const resume = new Promise(resolve => { release = resolve })
  options.before = async method => {
    if (kind !== method) return
    options.before = undefined
    entered()
    await resume
  }
  return { reached: () => Promise.race([reached, new Promise((_, reject) => {
    const timer = setTimeout(() => reject(new Error('Did not receive ' + kind)), 10000)
    timer.unref()
  })]), release }
}

async function device() {
  // Each page gets a different browser context, storage area and login.
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(10000)
  page.on('pageerror', err => errors.push(err.message))
  const editor = page.locator('.code-input')
  const manager = page.locator('.manager[open]')
  const panel = page.locator('.dav-panel')
  const menu = page.locator('.sync-panel')
  const dialog = page.locator('.sync-dialog[open]')
  const badge = page.locator('.save-status')
  const library = () => page.evaluate(() => JSON.parse(localStorage.getItem('mermaid-image-studio:documents:v1')))
  const selected = async () => { const lib = await library(); return lib.documents.find(doc => doc.id === lib.activeId) }
  const click = (name, scope = page) => scope.getByRole('button', { name, exact: true }).click()
  const state = text => badge.filter({ hasText: text }).waitFor()
  const open = async () => { await click('管理文档'); await click('WebDAV', manager); await panel.waitFor() }
  const connect = async (user = username) => {
    await open()
    await panel.getByLabel('WebDAV 文件夹地址').fill(base)
    await panel.getByLabel('用户名', { exact: true }).fill(user)
    await panel.getByLabel('应用密码').fill(password)
    await click('连接 WebDAV', panel)
    await panel.getByText('断开连接', { exact: true }).waitFor()
  }
  const close = () => click('关闭文档管理', manager)
  const save = async (key = 'Control') => {
    await editor.press(key + '+s')
    await state('已同步')
  }
  const compare = async () => {
    await state('版本冲突')
    await badge.click()
    await click('比较两个版本', menu)
    await dialog.waitFor()
  }
  const focus = async () => {
    await page.bringToFront()
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  }
  const code = async source => {
    await page.waitForFunction(text => document.querySelector('.code-input').value === text, source)
    await state('已同步')
  }
  await page.goto(app)
  await state('已保存到本地')
  return { page, editor, manager, panel, menu, dialog, badge, library, selected, click, state, open, connect, close, save, compare, focus, code }
}

try {
  const a = await device()
  await a.editor.fill(initial)
  await a.editor.press('Control+s')
  await a.state('已保存到本地')
  assert.equal((await a.selected()).code, initial)
  assert.equal(calls.length, 0)
  await a.page.locator('.document-title input').fill(title)
  await a.connect()
  await a.click('关联当前文档', a.panel)
  await a.dialog.waitFor()
  assert.equal(await a.dialog.getByLabel('远端文件名').inputValue(), title)
  assert.ok(!await a.dialog.getByRole('checkbox').isChecked())
  await shot(a.page, 'sync-link')
  await a.click('上传并关联', a.dialog)
  await a.manager.waitFor({ state: 'hidden' })
  await a.state('已同步')
  assert.equal(puts(), 1)
  assert.equal(serverDoc().code, initial)
  assert.equal(serverDoc().sync, undefined)
  await a.badge.press('ArrowDown')
  await a.menu.waitFor()
  await shot(a.page, 'sync-menu')
  await a.page.keyboard.press('Escape')
  await a.menu.waitFor({ state: 'hidden' })
  assert.equal(await a.badge.evaluate(e => document.activeElement === e), true)
  const b = await device()
  await b.connect()
  await b.click('关联当前文档', b.panel)
  await b.dialog.getByLabel('远端文件名').fill(title)
  await b.click('上传并关联', b.dialog)
  await b.dialog.getByText(/同名文件/).waitFor()
  assert.equal(puts(), 1)
  assert.equal((await b.selected()).sync, undefined)
  await b.click('取消', b.dialog)
  await shot(b.page, 'sync-remote')
  await b.click('打开编辑', b.panel)
  await b.code(initial)
  assert.equal((await b.library()).documents.length, 2)
  assert.notEqual((await b.selected()).id, (await a.selected()).id)
  await b.open()
  await b.click('继续编辑', b.panel)
  await b.state('已同步')
  assert.equal((await b.library()).documents.length, 2)
  await a.editor.fill(next)
  await pick(a.page.getByRole('combobox', { name: '图表主题' }), 'forest')
  await a.state('待同步')
  assert.equal(serverDoc().code, initial)
  await a.save('Meta')
  assert.equal(serverDoc().code, next)
  await b.focus()
  await b.code(next)
  assert.equal((await b.selected()).settings.theme, 'forest')
  await b.save()
  assert.equal(puts(), 2)
  console.log('WebDAV · explicit association, separate PCs, shortcuts, remote pull, styles and deduplication OK')

  // A paused write cannot acknowledge newer keystrokes. A second manual save
  // queues the latest revision and does not send an intermediate one.
  const slow = pauseNext('PUT')
  await a.editor.fill(initial)
  await a.editor.press('Control+s')
  await slow.reached()
  await a.editor.fill(next + '\n  C --> E[反馈]')
  await a.editor.press('Control+s')
  const latest = next + '\n  C --> E[退款短信]'
  await a.editor.fill(latest)
  assert.equal((await a.selected()).sync.dirty, true)
  slow.release()
  await a.state('已同步')
  assert.equal(serverDoc().code, latest)
  assert.equal(puts(), 4)
  await b.focus()
  await b.code(latest)
  const local = latest.replace('退款短信', '短信和邮件')
  const remote = latest.replace('主管审核', '财务复核')
  await b.editor.fill(local)
  await b.state('待同步')
  await a.editor.fill(remote)
  await a.save()
  await b.editor.press('Control+s')
  await b.compare()
  assert.equal(await b.dialog.getByLabel('本机版本源码').textContent(), local)
  assert.equal(await b.dialog.getByLabel('远端版本源码').textContent(), remote)
  assert.match(await b.dialog.getByLabel('远端版本源码').locator('mark').textContent(), /财务复核/)
  const [download] = await Promise.all([b.page.waitForEvent('download'), b.click('下载本机版本', b.dialog)])
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'))
  assert.equal(backup.code, local)
  assert.equal(backup.sync, undefined)
  assert.equal(serverDoc().code, remote)
  await shot(b.page, 'sync-compare')
  await b.click('只用本机版本', b.dialog)
  const newer = remote + '\n  E --> F[结束]'
  store(filename, JSON.stringify({ ...serverDoc(), code: newer }))
  await b.click('确认覆盖远端', b.dialog)
  await b.dialog.getByText(/版本已变化/).waitFor()
  assert.equal(serverDoc().code, newer)
  await b.click('保留两个版本', b.dialog)
  await b.state('已保存到本地')
  assert.equal((await b.selected()).code, local)
  assert.equal((await b.selected()).sync, undefined)
  const after = (await b.library()).documents
  assert.equal(after.length, 3)
  assert.equal(after.find(doc => doc.sync).code, newer)
  assert.equal(puts(), 5)
  console.log('WebDAV · queued Ctrl+S, conflict, stale-decision guard and local copy OK')

  await a.focus()
  await a.code(newer)
  await a.badge.click()
  const auto = a.menu.getByRole('switch', { name: '自动上传' })
  await auto.click()
  await a.page.locator('.sync-panel [aria-checked=true]').waitFor()
  await a.page.keyboard.press('Escape')
  const beforeAuto = puts()
  await a.editor.fill(next)
  await a.editor.fill(initial)
  await a.state('待同步')
  assert.equal(puts(), beforeAuto)
  await a.state('已同步')
  assert.equal(puts(), beforeAuto + 1)
  assert.equal(serverDoc().code, initial)
  await a.page.context().setOffline(true)
  await a.state('离线')
  await a.editor.fill(latest)
  await a.editor.press('Control+s')
  await a.state('离线 · 待同步')
  assert.equal((await a.selected()).code, latest)
  assert.equal(serverDoc().code, initial)
  await a.page.context().setOffline(false)
  await a.state('已同步')
  assert.equal(serverDoc().code, latest)
  const saved = JSON.stringify(await a.library())
  for (const secret of [base, username, password]) assert.ok(!saved.includes(secret))
  const count = calls.length
  await a.page.reload()
  await a.state('WebDAV 未连接')
  assert.equal(calls.length, count)
  await a.editor.fill(initial)
  await a.state('待连接同步')
  options.allow = 'Basic ' + Buffer.from('另一账号:' + password).toString('base64')
  await a.connect('另一账号')
  await a.close()
  await a.editor.press('Control+s')
  await a.state('待连接同步')
  assert.equal(serverDoc().code, latest)
  await a.open()
  await a.click('断开连接', a.panel)
  await a.close()
  options.expose = false
  await a.connect()
  await a.close()
  await a.state('已同步')
  assert.equal(serverDoc().code, initial)
  options.expose = true
  console.log('WebDAV · debounce, offline recovery, reload, account isolation and DAV:getetag fallback OK')

  // A server change between read and write pauses sync, never auto-recreates
  // a deleted file, and allows remaining local work to continue independently.
  options.conflict = true
  await a.editor.fill(next)
  await a.editor.press('Control+s')
  await a.state('同步失败')
  assert.equal(serverDoc().code, initial)
  await a.save()
  assert.equal(serverDoc().code, next)
  files.delete(filename)
  const writes = puts()
  await a.editor.fill(initial)
  await a.editor.press('Control+s')
  await a.state('同步失败')
  await a.badge.click()
  await a.menu.getByText(/HTTP 404/).waitFor()
  await a.click('解除关联', a.menu)
  await a.click('解除关联', a.dialog)
  await a.state('已保存到本地')
  assert.equal((await a.selected()).sync, undefined)
  assert.equal((await a.selected()).code, initial)
  await a.editor.press('Control+s')
  assert.equal(puts(), writes)
  assert.equal(files.size, 0)
  console.log('WebDAV · 412, remote removal and safe unlink OK')

  // Saving from the title or inside a node must include the unblurred edit.
  await a.badge.click()
  await a.click('关联当前文档', a.menu)
  await a.click('上传并关联', a.dialog)
  await a.state('已同步')
  const titleInput = a.page.locator('.document-title input')
  await titleInput.fill('售后退款')
  await titleInput.press('Meta+s')
  await a.state('已同步')
  assert.equal(serverDoc().title, '售后退款')
  assert.equal(files.size, 1)
  const node = a.page.locator('.diagram .is-node-editable[data-id="B"]')
  const draft = a.page.locator('.inline-node-editor')
  await node.dblclick()
  await draft.fill('人工审核')
  await draft.press('Control+s')
  await draft.waitFor({ state: 'hidden' })
  await a.state('已同步')
  assert.match(serverDoc().code, /人工审核/)
  // The active editor may have opened after a background check was sent.
  const stale = pauseNext('GET')
  store(filename, JSON.stringify({ ...serverDoc(), code: next }))
  await a.focus()
  await stale.reached()
  await node.dblclick()
  await draft.fill('正在输入的节点')
  const response = a.page.waitForResponse(r => r.url().startsWith(base) && r.request().method() === 'GET')
  stale.release()
  await (await response).finished()
  await a.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await draft.inputValue(), '正在输入的节点')
  assert.match(await a.editor.inputValue(), /人工审核/)
  await draft.press('Escape')
  await a.focus()
  await a.code(next)
  // Only the last known, strong revision may be replaced, even on retry.
  const verified = files.get(filename)
  files.set(filename, { ...verified, etag: 'W/"weak"' })
  const beforeWeak = puts()
  await a.editor.fill(initial)
  await a.editor.press('Control+s')
  await a.state('同步失败')
  assert.equal(puts(), beforeWeak)
  files.set(filename, verified)
  await a.save()
  assert.equal(serverDoc().code, initial)
  console.log('WebDAV · title and inline save, draft protection during slow pull and weak tags OK')

  // Both devices read the same revision, then race at the PUT boundary.
  // Only the winner writes. The other sees both versions without a retry.
  await b.open()
  await b.click('继续编辑', b.panel)
  await b.code(initial)
  const concurrent = pauseNext('PUT')
  const start = puts()
  await b.editor.fill(local)
  await b.editor.press('Control+s')
  await concurrent.reached()
  await a.editor.fill(remote)
  await a.save()
  concurrent.release()
  await b.compare()
  assert.equal(serverDoc().code, remote)
  assert.equal(await b.dialog.getByLabel('本机版本源码').textContent(), local)
  assert.equal(await b.dialog.getByLabel('远端版本源码').textContent(), remote)
  await b.click('只用远端版本', b.dialog)
  await b.click('确认覆盖本机', b.dialog)
  await b.code(remote)
  assert.equal(puts(), start + 2)
  assert.deepEqual(errors, [])
  console.log('WebDAV · racing conditional writes, immediate review and confirmed remote version OK')
} catch (e) {
  if (process.env.SHOTS) {
    for (const [i, context] of browser.contexts().entries()) await shot(context.pages()[0], 'sync-failed-' + i)
  }
  console.error(errors)
  throw e
} finally {
  await browser.close()
  server.close()
}
