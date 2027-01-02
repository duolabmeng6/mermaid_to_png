import assert from 'node:assert/strict'
import { launch } from './launch.mjs'
import { app, base, calls, files, options, password, pauseNext, server, username, storedDoc } from './dav-fixture.mjs'

const browser = await launch()
const key = 'mermaid-image-studio:webdav:v1'
const requests = () => calls.filter(method => method === 'PROPFIND').length
const errors = []
const shot = async (target, name) => {
  if (process.env.SHOTS) await target.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
}

async function device(blockPasswords = false, context = browser) {
  const page = await context.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(12000)
  page.on('pageerror', e => errors.push(e.message))
  if (blockPasswords) await page.addInitScript(() => {
    const open = IDBFactory.prototype.open
    IDBFactory.prototype.open = function (name, ...args) {
      if (name.endsWith('dav-credentials')) throw new DOMException('Denied', 'SecurityError')
      return open.call(this, name, ...args)
    }
  })
  await page.goto(app)
  const dialog = page.locator('.system-settings[open]')
  const text = label => dialog.getByText(label, { exact: true }).waitFor()
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const settings = () => click('系统设置')
  const save = dialog.getByRole('checkbox', { name: '记住密码并自动连接' })
  const address = dialog.getByLabel('WebDAV 文件夹地址')
  const user = dialog.getByLabel('用户名', { exact: true })
  const secret = dialog.getByLabel('应用密码', { exact: true })
  const connect = () => click('连接 WebDAV')
  const profile = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key)
  const reload = async () => { await page.reload(); await settings() }
  const fill = async () => {
    await address.fill(base)
    await user.fill(username)
    await secret.fill(password)
  }
  await settings()
  return { page, dialog, save, address, user, secret, fill, settings, connect, text, click, profile, reload }
}

async function stored(page) {
  const records = await page.evaluate(async () => {
    const open = indexedDB.open('mermaid-image-studio:dav-credentials')
    const db = await new Promise((resolve, reject) => {
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const request = db.transaction('passwords').objectStore('passwords').getAll()
    db.close()
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result.map(record => ({
        extractable: record.key.extractable, size: record.ciphertext.byteLength, text: JSON.stringify(record),
      })))
      request.onerror = () => reject(request.error)
    })
  })
  for (const record of records) {
    assert.equal(record.extractable, false)
    assert.ok(record.size > 0)
    assert.ok(!record.text.includes(password))
  }
  return records.length
}

async function sharedLogin() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })
  const a = await device(false, context)
  await a.fill()
  await a.save.check()
  await a.connect()
  await a.text('已连接')
  options.unavailable = 503
  const b = await device(false, context)
  await b.text('等待重连')
  const slow = pauseNext('PROPFIND')
  options.unavailable = 0
  await b.dialog.getByRole('button', { name: '立即重连', exact: true }).click()
  await slow.reached()
  try {
    await a.click('断开连接')
    await b.text('未连接')
    assert.ok((await b.profile()).paused)
  } finally { slow.release() }
  const paused = requests()
  await context.setOffline(true)
  await b.text('离线')
  await context.setOffline(false)
  await b.text('未连接')
  assert.equal(requests(), paused)
  await a.connect()
  await a.text('已连接')
  await b.text('已连接')
  assert.equal(requests(), paused + 2)
  options.unavailable = 503
  await b.reload()
  await b.text('等待重连')
  await b.click('暂停重连')
  await a.text('未连接')
  options.unavailable = 0
  await a.click('忘记密码')
  await b.dialog.getByRole('button', { name: '忘记密码', exact: true }).waitFor({ state: 'hidden' })
  await b.reload()
  await b.text('未连接')
  assert.equal(requests(), paused + 3)
  await context.close()
  console.log('WebDAV · pause, cancel a slow retry, reconnect and forget across two tabs OK')
}

async function reconnect() {
  const d = await device()
  await d.fill()
  await d.save.check()
  await d.connect()
  await d.text('已连接')
  const initial = requests()
  options.unavailable = 503
  await d.reload()
  await d.text('等待重连')
  assert.equal(requests(), initial + 1)
  assert.equal(await d.address.inputValue(), base)
  assert.ok(await d.dialog.getByRole('button', { name: '复制地址' }).isEnabled())
  const slow = pauseNext('PROPFIND')
  options.unavailable = 0
  await shot(d.dialog, 'retry-startup')
  await slow.reached()
  try {
    await d.text('正在重连')
    await d.page.evaluate(() => {
      for (let i = 0; i < 4; i++) window.dispatchEvent(new Event('online'))
    })
    assert.equal(requests(), initial + 2)
  } finally { slow.release() }
  await d.text('已连接')
  await d.click('关闭设置')
  await d.click('选择文档')
  await d.page.locator('.switch-panel').getByRole('button', { name: '管理', exact: true }).waitFor()
  await d.page.keyboard.press('Escape')
  assert.equal(requests(), initial + 2)
  console.log('WebDAV · saved login recovers from 503 without another online event or duplicate probes OK')

  // A lost connection must not turn a local draft into an upload.
  assert.equal(files.size, 0)
  await d.click('保存至云端')
  const status = text => d.page.locator('.save-status').filter({ hasText: text }).waitFor()
  await status('已同步')
  const puts = () => calls.filter(method => method === 'PUT').length
  const count = puts()
  options.unavailable = 502
  const editor = d.page.locator('.code-input')
  const code = 'flowchart TD\nA[离线输入] --> B[继续编辑]'
  await editor.fill(code)
  await editor.press('Control+s')
  await status('等待重连')
  await shot(d.page.locator('.document-bar'), 'retry-header')
  assert.equal(puts(), count)
  const latest = code + '\nB --> C[恢复后上传这一版]'
  await editor.fill(latest)
  options.unavailable = 0
  await status('已同步')
  assert.equal(puts(), count + 1)
  assert.equal(storedDoc().code, latest)
  await d.settings()
  await d.text('已连接')
  console.log('WebDAV · live outage and continued editing resume exactly the newest linked auto draft OK')

  options.unavailable = 429
  options.retryAfter = '90'
  await d.reload()
  await d.text('等待重连')
  const limited = requests()
  const retry = d.dialog.getByRole('button', { name: '立即重连', exact: true })
  assert.ok(await retry.isDisabled())
  await d.page.context().setOffline(true)
  await d.text('离线')
  await d.page.context().setOffline(false)
  await d.text('等待重连')
  assert.equal(requests(), limited)
  await d.click('暂停重连')
  await d.text('未连接')
  assert.equal((await d.profile()).paused, true)
  await d.reload()
  await d.text('未连接')
  assert.equal(requests(), limited)
  console.log('WebDAV · Retry-After honored across offline/online and explicit pause persists through reload OK')

  options.retryAfter = ''
  options.unavailable = 503
  await d.connect()
  await d.text('等待重连')
  assert.ok(!(await d.profile()).paused)
  const held = pauseNext('PROPFIND')
  options.unavailable = 0
  await retry.click()
  await held.reached()
  try {
    await d.text('正在重连')
    await d.click('暂停重连')
    await d.text('未连接')
  } finally { held.release() }
  await d.reload()
  await d.text('未连接')
  assert.equal(requests(), limited + 2)
  await d.connect()
  await d.text('已连接')
  await d.click('关闭设置')
  await status('已同步')
  console.log('WebDAV · manual retry, cancel during slow response and resume using the same saved login OK')

  options.unavailable = 403
  await d.reload()
  await d.dialog.getByText(/HTTP 403/).waitFor()
  const denied = requests()
  await d.page.context().setOffline(true)
  await d.text('离线')
  options.unavailable = 0
  await d.page.context().setOffline(false)
  await d.text('未连接')
  assert.equal(requests(), denied)
  assert.ok((await d.profile()).credential)
  await d.click('忘记密码')
  console.log('WebDAV · permission failure stops retries and preserves saved credentials OK')

  const anonymous = await device()
  options.anonymous = true
  await anonymous.address.fill(base)
  await anonymous.connect()
  await anonymous.text('已开启自动连接')
  await anonymous.click('关闭自动连接')
  await anonymous.text('仅本次连接')
  await anonymous.click('开启自动连接')
  await anonymous.text('已开启自动连接')
  await anonymous.reload()
  await anonymous.text('已连接')
  await anonymous.click('关闭自动连接')
  await anonymous.reload()
  await anonymous.text('未连接')
  options.anonymous = false
  assert.equal(puts(), count + 1)
  console.log('WebDAV · passwordless directory can opt into automatic login and switch it off OK')
}

try {
  const cold = await device()
  await cold.page.keyboard.press('Escape')
  const editor = cold.page.locator('.code-input')
  const local = 'flowchart LR\n申请报销 --> 主管审批'
  await editor.fill(local)
  await cold.settings()
  await cold.fill()
  const transport = /\/(?:webDav|davSettings)(?:-[\w-]+\.js|\.ts)(?:\?.*)?$/
  assert.equal(await cold.page.evaluate(pattern => performance.getEntriesByType('resource')
    .some(entry => new RegExp(pattern).test(entry.name)), transport.source), false)
  await cold.page.route(transport, route => route.abort())
  await cold.connect()
  await cold.dialog.getByText(/未能加载 WebDAV 组件/).waitFor()
  assert.equal(requests(), 0)
  assert.equal(await cold.profile(), null)
  await cold.page.keyboard.press('Escape')
  assert.equal(await editor.inputValue(), local)
  await cold.page.reload()
  assert.equal(await editor.inputValue(), local)
  await cold.page.close()
  console.log('Local editing needs neither WebDAV transport nor settings sync, failed client load preserves the local file')
  const a = await device()
  assert.ok(await a.save.isChecked())
  assert.ok(await a.dialog.getByLabel('记住地址和用户名').isChecked())
  await a.fill()
  assert.ok(await a.save.isChecked())
  await a.secret.fill('wrong')
  await a.connect()
  await a.dialog.getByText(/401.*认证失败/).waitFor()
  assert.equal(await a.profile(), null)
  await a.secret.fill(password)
  await shot(a.dialog, 'login')
  await a.connect()
  await a.text('已记住密码')
  await shot(a.dialog, 'connected')
  const original = await a.profile()
  assert.equal(original.base, base)
  assert.equal(original.username, username)
  assert.ok(original.credential)
  assert.equal(await stored(a.page), 1)
  assert.ok(!await a.page.evaluate(text => JSON.stringify([localStorage, sessionStorage]).includes(text), password))
  const count = requests()
  await a.reload()
  await a.text('已连接')
  assert.equal(requests(), count + 1)
  await a.click('断开连接')
  assert.equal(await a.secret.inputValue(), '')
  assert.equal((await a.profile()).paused, true)
  await a.reload()
  await a.text('未连接')
  assert.equal(requests(), count + 1)
  assert.ok(await a.save.isChecked())
  await a.user.fill('另一个用户名')
  assert.equal(await a.save.isChecked(), false)
  assert.equal(await a.secret.inputValue(), '')
  await a.user.fill(username)
  await a.connect()
  await a.text('已连接')
  assert.ok(!(await a.profile()).paused)
  assert.equal((await a.profile()).credential, original.credential)
  console.log('WebDAV · default encrypted login, failed login, reconnect, pause, account boundary OK')

  await a.click('忘记密码')
  await a.text('仅本次连接')
  assert.equal((await a.profile()).credential, undefined)
  assert.equal(await stored(a.page), 0)
  await a.reload()
  await a.text('未连接')
  assert.equal(await a.save.isChecked(), false)
  assert.equal(await a.secret.inputValue(), '')
  assert.equal(await a.address.inputValue(), base)
  await a.secret.fill(password)
  await a.connect()
  await a.text('仅本次连接')
  await a.click('记住密码')
  await a.text('已记住密码')
  assert.equal(await stored(a.page), 1)
  const slow = pauseNext('PROPFIND')
  await a.reload()
  await slow.reached()
  const connecting = a.dialog.getByRole('button', { name: '正在连接…' })
  await connecting.waitFor()
  assert.equal(await connecting.getAttribute('aria-busy'), 'true')
  assert.equal(await connecting.evaluate(el => getComputedStyle(el).opacity), '1')
  await a.click('取消连接')
  await a.text('未连接')
  slow.release()
  assert.equal((await a.profile()).paused, true)
  await a.connect()
  await a.text('已连接')
  console.log('WebDAV · forget without sign-out, save while signed in, cancel slow auto-connect OK')

  const before = requests()
  await a.page.addInitScript(() => {
    if (!sessionStorage.wasOffline) Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    sessionStorage.wasOffline = '1'
  })
  await a.reload()
  await a.text('离线')
  assert.equal(requests(), before)
  await a.page.evaluate(() => {
    delete navigator.onLine
    window.dispatchEvent(new Event('online'))
  })
  await a.text('已连接')
  assert.equal(requests(), before + 1)
  options.expired = true
  await a.reload()
  await a.text('登录已失效，请重新连接')
  assert.equal(await a.secret.inputValue(), '')
  assert.equal((await a.profile()).credential, undefined)
  assert.equal(await stored(a.page), 0)
  options.expired = false
  console.log('WebDAV · offline start, online restoration, expired password removal OK')

  const b = await device()
  await b.fill()
  await b.save.check()
  await b.connect()
  await b.text('已记住密码')
  const start = requests()
  await b.page.evaluate(key => {
    const saved = JSON.parse(localStorage.getItem(key))
    localStorage.setItem(key, JSON.stringify({ ...saved, username: '不同的用户名' }))
  }, key)
  await b.reload()
  await b.dialog.getByText(/无法读取已保存的密码/).waitFor()
  assert.equal(requests(), start)
  await b.click('忘记密码')
  assert.equal(await stored(b.page), 0)

  const c = await device(true)
  await c.fill()
  await c.save.check()
  await c.connect()
  await c.text('已连接')
  await c.dialog.getByText(/无法加密保存密码/).waitFor()
  assert.deepEqual(await c.profile(), { base, username })
  assert.ok(!await c.page.evaluate(text => JSON.stringify([localStorage, sessionStorage]).includes(text), password))
  await c.reload()
  await c.text('未连接')
  assert.equal(await c.address.inputValue(), base)
  assert.equal(await c.secret.inputValue(), '')
  const guest = await device()
  await guest.dialog.getByLabel('记住地址和用户名').uncheck()
  await guest.fill()
  assert.equal(await guest.save.isChecked(), false)
  await guest.connect()
  await guest.text('仅本次连接')
  const prior = requests()
  await guest.reload()
  await guest.text('未连接')
  assert.equal(await guest.address.inputValue(), '')
  assert.equal(await guest.user.inputValue(), '')
  assert.equal(await guest.save.isChecked(), false)
  assert.equal(await guest.dialog.getByLabel('记住地址和用户名').isChecked(), false)
  assert.equal(await guest.profile(), null)
  assert.equal(requests(), prior)
  assert.ok(!calls.includes('PUT'))
  console.log('WebDAV · changed identity sends no password, unavailable database never falls back to plaintext OK')
  await sharedLogin()
  await reconnect()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.close()
}
