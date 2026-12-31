import assert from 'node:assert/strict'
import { app, base, calls, files, options, pauseNext, password, server, username, storeDoc, storedDoc } from './dav-fixture.mjs'
import { launch } from './launch.mjs'

const browser = await launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.setDefaultTimeout(14000)
const l = selector => page.locator(selector)
const settings = l('.system-settings[open]')
const dialog = l('.action-dialog[open]')
const editor = l('.code-input')
const badge = l('.save-status')
const state = text => badge.filter({ hasText: text }).waitFor()
const click = (name, parent = page) => parent.getByRole('button', { name, exact: true }).click()
const filename = title => title + '.md'
const read = title => storedDoc(filename(title))
const count = () => calls.filter(item => item === 'PUT').length
const library = () => page.evaluate(() => JSON.parse(localStorage.getItem('mermaid-image-studio:documents:v1')))
const code = 'flowchart LR\nA[提交出差申请] --> B[财务审核]'
const shot = async name => {
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
}
async function login(user, remember = false) {
  await click('系统设置')
  if (await settings.getByRole('button', { name: '断开连接', exact: true }).isVisible()) {
    await click('断开连接', settings)
  }
  await settings.getByLabel('WebDAV 文件夹地址').fill(base)
  await settings.getByLabel('用户名', { exact: true }).fill(user)
  await settings.getByLabel('应用密码', { exact: true }).fill(password)
  if (remember) {
    await settings.getByLabel('记住地址和用户名').check()
    await settings.getByRole('checkbox', { name: /记住密码/ }).check()
  } else await settings.getByLabel('记住地址和用户名').uncheck()
  await click('连接 WebDAV', settings)
  await settings.getByText('已连接', { exact: true }).waitFor()
  await click('关闭设置', settings)
}
async function create(title) {
  await click('新建文档')
  await dialog.getByLabel('文档名称').fill(title)
  assert.ok(await dialog.getByLabel('联网后保存至云端').isChecked())
  await click('创建并等待上传', dialog)
  await dialog.waitFor({ state: 'hidden' })
  // The first blank document may be opened after connectivity is lost.
  if (title === '保密草稿') {
    await click('画第一个节点')
    const name = page.getByLabel('节点名称', { exact: true })
    await name.fill('核对差旅凭证')
    await name.press('Enter')
    await page.locator('.diagram .is-node-editable').filter({ hasText: '核对差旅凭证' }).waitFor()
  }
  await editor.fill(code)
  await editor.press('Control+s')
  await state('离线 · 待上传')
  assert.match((await library()).documents.find(doc => doc.title === title).pendingUpload, /^[0-9a-f]{64}$/)
}
async function cancel() {
  await badge.click()
  await click('取消待上传', l('.sync-panel'))
  await state('已保存到本地')
  await page.keyboard.press('Escape')
}
try {
  await page.goto(app)
  await login(username)
  await page.context().setOffline(true)
  await create('保密草稿')
  await cancel()
  await create('出差报销')
  await shot('queued-draft')
  const changed = code + ' --> C[票据复核]'
  await editor.fill(changed)
  await editor.press('Control+s')
  await state('离线 · 待上传')
  assert.equal(count(), 0)
  const saved = JSON.stringify(await library())
  for (const field of [username, password, base]) assert.ok(!saved.includes(field))

  // Leave before coming back online, then sign in to another account.
  await page.goto('about:blank')
  await page.context().setOffline(false)
  await page.goto(app)
  await state('待连接原目录')
  const other = '第二个账号'
  options.allow = 'Basic ' + Buffer.from(other + ':' + password).toString('base64')
  await login(other)
  await state('待连接原目录')
  await badge.click()
  await l('.sync-panel').getByText(/文档不会上传到这里/).waitFor()
  await shot('queued-other-account')
  await page.keyboard.press('Escape')
  assert.equal(count(), 0)
  await login(username, true)
  await state('已同步')
  assert.equal(read('出差报销').code, changed)
  assert.equal(read('出差报销').pendingUpload, undefined)
  assert.equal(count(), 2)
  assert.ok(!(await library()).documents.some(doc => doc.pendingUpload))
  await page.reload()
  await state('已同步')
  assert.equal(count(), 2)
  console.log('WebDAV · deferred creation, cancel, restart, account guard, latest source and single upload OK')

  // A different device created the name while this device was offline.
  await page.context().setOffline(true)
  await create('另一台也在编辑')
  storeDoc(filename('另一台也在编辑'), { ...read('出差报销'), title: '云端先创建', code: changed })
  await page.context().setOffline(false)
  await state('云端保存失败')
  assert.equal(count(), 2)
  await click('重试保存')
  const rename = l('.sync-dialog[open]')
  await rename.waitFor()
  assert.equal(await rename.getByLabel('远端文件名').inputValue(), '另一台也在编辑 2')
  await click('保存至云端', rename)
  await state('已同步')
  assert.equal(read('另一台也在编辑').code, changed)
  assert.equal(read('另一台也在编辑 2').code, code)
  assert.equal(count(), 4)
  console.log('WebDAV · deferred name conflict requires a distinct file, original preserved OK')

  // Only the in-memory test server sees files. No external service sees the assistant request.
  const generated = 'flowchart TD\nG[领取设备] --> H[签收]'
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (!url.protocol.startsWith('http') || [new URL(app).origin, new URL(base).origin].includes(url.origin)) return route.continue()
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,content-type',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers })
    if (url.pathname.endsWith('/models')) return route.fulfill({ headers, json: { data: [{ id: 'deepseek-v4-flash' }] } })
    if (!url.pathname.endsWith('/chat/completions')) return route.abort()
    const content = '~~~mermaid\n' + generated + '\n~~~'
    return route.fulfill({ headers, contentType: 'text/event-stream', body:
      'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n' })
  })
  await click('AI 助手')
  await click('助手设置')
  await settings.getByLabel('API 密钥', { exact: true }).fill('test-only-credential')
  await settings.getByText(/已获取 1 个模型/).waitFor()
  await click('保存设置', settings)
  const question = l('#ai-chat textarea')
  await question.fill('画出设备签收流程')
  await question.press('Enter')
  await click('另存为新文档')
  await dialog.getByText('将 AI 图表另存为新文档').waitFor()
  const name = dialog.getByLabel('文档名称')
  assert.equal(await name.inputValue(), '领取设备流程图')
  assert.ok(await name.evaluate(input => input === document.activeElement))
  assert.ok(await dialog.getByLabel('同时保存至云端').isChecked())
  await click('取消', dialog)
  assert.equal(await editor.inputValue(), code)
  assert.equal(count(), 4)
  await click('另存为新文档')
  await dialog.getByLabel('文档名称').fill('设备签收')
  await shot('ai-new-document')
  await click('创建并同步', dialog)
  await dialog.waitFor({ state: 'hidden' })
  await state('已同步')
  assert.equal(await editor.inputValue(), generated)
  assert.equal(read('设备签收').code, generated)
  assert.equal(count(), 6)
  assert.equal(files.has(filename('保密草稿')), false)
  assert.deepEqual(errors, [])
  console.log('AI copy · user-selectable destination, cancel and confirmed cloud upload OK')

  if (await page.getByRole('button', { name: '收起助手' }).isVisible()) await click('收起助手')
  await page.context().setOffline(true)
  await create('出差计划 A')
  await create('出差计划 B')
  await page.goto('about:blank')
  await page.context().setOffline(false)
  await page.goto(app)
  await state('已同步')
  assert.equal(count(), 10)
  for (const name of ['出差计划 A', '出差计划 B']) assert.equal(read(name).code, code)
  await page.reload()
  await state('已同步')
  assert.equal(count(), 10)
  assert.deepEqual(errors, [])
  console.log('WebDAV · multiple pending files survive a closed tab and resume once on automatic login OK')
  // A successful first PUT followed by an interrupted GET must only
  // resume verification on restart, including when the remote file changed.
  for (const changed of [false, true]) {
    const title = changed ? '已上传但被他人修改' : '已上传待核对'
    const before = count()
    await page.context().setOffline(true)
    await create(title)
    const pending = pauseNext('GET')
    await page.context().setOffline(false)
    try {
      await pending.reached()
      const doc = (await library()).documents.find(doc => doc.title === title)
      assert.equal(doc.uploadReceipt.name, filename(title))
      assert.equal(read(title).uploadReceipt, undefined)
      assert.equal(read(title).code, code)
      await page.goto('about:blank')
    } finally { pending.release() }
    const other = code + ' --> Z[财务总监复核]'
    if (changed) storeDoc(filename(title), { ...read(title), code: other })
    await page.goto(app)
    if (changed) {
      await state('云端保存失败')
      await badge.click()
      const popover = l('.sync-panel')
      await popover.getByText(/云端内容有变化/).waitFor()
      await shot('receipt-conflict')
      await click('取消核对，保留两端文件', popover)
      await state('已保存到本地')
      await page.keyboard.press('Escape')
      assert.equal(read(title).code, other)
      assert.equal(await editor.inputValue(), code)
    } else {
      await state('已同步')
      assert.equal(read(title).code, code)
      await shot('receipt-recovered')
    }
    assert.equal(count(), before + 2)
    const doc = (await library()).documents.find(doc => doc.title === title)
    assert.equal(doc.uploadReceipt, undefined)
    assert.equal(doc.pendingUpload, undefined)
    assert.equal(!!doc.sync, !changed)
  }
  assert.deepEqual(errors, [])
  console.log('WebDAV · resume first PUT verification after restart, no duplicate, no overwrite on divergence OK')
} catch (e) {
  await shot('deferred-error')
  throw e
} finally {
  await browser.close()
  server.close()
}
