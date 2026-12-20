import assert from 'node:assert/strict'
import { launch } from './launch.mjs'
import { app, base, calls, options, password, pauseNext, server, username } from './dav-fixture.mjs'

const browser = await launch()
const key = 'mermaid-image-studio:webdav:v1'
const requests = () => calls.filter(method => method === 'PROPFIND').length
const errors = []
const shot = async (target, name) => {
  if (process.env.SHOTS) await target.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
}

async function device(blockPasswords = false) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })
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
  const close = () => click('关闭设置')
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
  return { page, dialog, save, address, user, secret, fill, settings, close, connect, text, click, profile, reload }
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

try {
  const a = await device()
  assert.equal(await a.save.isChecked(), false)
  await a.fill()
  await a.save.check()
  assert.ok(await a.dialog.getByLabel('记住地址和用户名').isChecked())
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
  console.log('WebDAV · opt-in only, failed login, encrypted storage, reconnect, pause, account boundary OK')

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
  await c.dialog.getByText(/无法保存登录信息/).waitFor()
  assert.equal(await c.profile(), null)
  assert.ok(!await c.page.evaluate(text => JSON.stringify([localStorage, sessionStorage]).includes(text), password))
  assert.ok(!calls.includes('PUT'))
  assert.deepEqual(errors, [])
  console.log('WebDAV · changed identity sends no password, unavailable database never falls back to plaintext OK')
} finally {
  await browser.close()
  server.close()
}
