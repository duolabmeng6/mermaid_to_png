import assert from 'node:assert/strict'
import { launch } from './launch.mjs'
import { app, base, calls, files, options, password, server, store, username } from './dav-fixture.mjs'

const browser = await launch()
const file = 'mermaid-studio.settings.json'
const key = 'mermaid-image-studio:assistant:v1'
const promptKey = 'mermaid-image-studio:assistant-prompt:v1'
const demo = 'only-for-settings-tests'
const errors = []
const puts = () => calls.filter(method => method === 'PUT').length
const get = (scope, name) => scope.getByRole('button', { name, exact: true })
const click = (scope, name) => get(scope, name).click()
const shot = async (panel, name) => {
  if (process.env.SHOTS) await panel.screenshot({ path: process.env.SHOTS + '/' + name + '.png', animations: 'disabled' })
}
async function device() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  // No live model or external WebDAV service.
  await page.route('https://api.deepseek.com/**', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization,Content-Type' },
    json: { data: [{ id: 'deepseek-v4-flash' }] },
  }))
  await page.goto(app)
  const settings = page.locator('.system-settings[open]')
  const control = settings.getByRole('region', { name: '系统配置同步' })
  const auto = control.getByRole('switch', { name: '自动上传系统配置' })
  const check = control.getByRole('checkbox')
  const open = () => click(page, '系统设置')
  const close = () => click(settings, '关闭设置')
  const tap = name => click(settings, name)
  const read = k => page.evaluate(name => localStorage.getItem(name), k)
  const change = async text => {
    await tap('AI 助手')
    await tap('系统提示词')
    await settings.getByRole('textbox', { name: '系统提示词' }).fill(text)
    await tap('保存提示词')
    await tap('WebDAV 同步')
  }
  const connect = async () => {
    await settings.getByLabel('WebDAV 文件夹地址').fill(base)
    await settings.getByLabel('用户名', { exact: true }).fill(username)
    await settings.getByLabel('应用密码', { exact: true }).fill(password)
    await tap('连接 WebDAV')
    await control.waitFor()
  }
  const has = text => control.getByText(text, { exact: false }).first().waitFor()
  const synced = () => has('系统配置已上传')
  return { page, settings, control, auto, check, open, close, tap, read, change, connect, has, synced }
}

try {
  const a = await device()
  const first = '测试系统提示词。开始节点使用橙色。'
  await a.open()
  await a.tap('AI 助手')
  await a.settings.getByLabel('API 密钥', { exact: true }).fill(demo)
  await a.settings.getByLabel('在此设备记住密钥').check()
  await a.settings.getByLabel('流式回复').uncheck()
  await a.tap('保存设置')
  await a.settings.waitFor({ state: 'hidden' })
  await a.open()
  await a.change(first)
  await a.connect()
  assert.equal(await a.auto.getAttribute('aria-checked'), 'false')
  assert.equal(await a.check.isChecked(), false)
  assert.equal(puts(), 0)
  await a.check.check()
  await a.tap('上传系统配置')
  await a.synced()
  const initial = files.get(file).source
  for (const text of [demo, first, base, username, password, 'api.deepseek.com', 'flowchart']) assert.ok(!initial.includes(text))
  assert.equal(files.size, 1)
  await a.auto.click()
  await a.has('系统配置已同步')
  await shot(a.settings, 'webdav-config')
  console.log('Config · explicit key inclusion, encrypted file, no document writes OK')

  const b = await device()
  await b.open()
  await b.connect()
  await b.has('云端已有配置')
  await b.auto.click()
  await b.has('云端已有不同的配置')
  assert.equal(puts(), 1)
  await b.tap('下载系统配置')
  await b.has('将云端配置应用到本机')
  await b.tap('取消')
  assert.equal(await b.read(key), null)
  await b.tap('下载系统配置')
  await b.check.check()
  await shot(b.settings, 'webdav-config-download')
  await b.tap('确认下载并应用')
  await b.has('已下载并应用系统配置')
  assert.equal(await b.read(promptKey), first)
  const saved = JSON.parse(await b.read(key))
  assert.equal(saved.apiKey, demo)
  assert.equal(saved.remember, true)
  assert.equal(saved.stream, false)
  assert.ok(!(await b.settings.innerText()).includes(demo))
  await b.close()
  const second = '续改流程图请保留颜色。'
  await a.change(second)
  await a.synced()
  assert.equal(puts(), 2)
  await b.page.reload()
  await b.page.waitForFunction(([k, text]) => localStorage.getItem(k) === text, [promptKey, second])
  assert.equal(puts(), 2)
  await b.open()
  await b.control.waitFor()
  assert.equal(await b.auto.getAttribute('aria-checked'), 'true')
  assert.equal(await b.check.isChecked(), true)
  await b.auto.click()
  console.log('Config · independent device, confirmation, automatic upload and reconnect pull OK')

  await a.auto.click()
  await b.change('B 的修改')
  await b.tap('上传系统配置')
  await b.has('用本机配置覆盖云端')
  await a.change('A 的修改')
  await a.tap('上传系统配置')
  await a.tap('确认覆盖云端')
  await a.synced()
  const latest = files.get(file).source
  await b.tap('确认覆盖云端')
  await b.has('配置已变化')
  assert.equal(files.get(file).source, latest)
  assert.equal(await b.read(promptKey), 'B 的修改')
  await b.auto.click()
  await b.has('两端配置都已修改')
  await b.auto.click()
  options.expose = false
  await b.tap('下载系统配置')
  await b.tap('确认下载并应用')
  await b.has('已下载并应用系统配置')
  assert.equal(await b.read(promptKey), 'A 的修改')
  await b.check.uncheck()
  await b.tap('上传系统配置')
  await b.has('会移除云端配置')
  await b.tap('确认覆盖云端')
  await b.synced()
  options.expose = true
  assert.equal(puts(), 4)
  store(file, '{"format":"broken"}')
  await b.tap('下载系统配置')
  await b.has('无法读取云端系统配置')
  assert.equal(await b.read(promptKey), 'A 的修改')
  assert.equal(JSON.parse(await b.read(key)).apiKey, demo)
  assert.deepEqual(errors, [])
  console.log('Config · stale confirmation, conflicting changes, CORS ETag fallback and corrupt files OK')
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
}
