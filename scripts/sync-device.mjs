import { saveSample } from './save-sample.mjs'
import assert from 'node:assert/strict'
import { app, base, password, username } from './dav-fixture.mjs'

export async function syncDevice(browser, errors) {
  // Each page gets a different browser context, storage area and login.
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(10000)
  page.on('pageerror', err => errors.push(err.message))
  const editor = page.locator('.code-input')
  const manager = page.locator('.manager[open]')
  const panel = page.locator('.dav-panel')
  const settings = page.locator('.system-settings[open]')
  const menu = page.locator('.sync-panel')
  const dialog = page.locator('.sync-dialog[open]')
  const badge = page.locator('.save-status')
  const library = () => page.evaluate(() => JSON.parse(localStorage.getItem('mermaid-image-studio:documents:v1')))
  const selected = async () => { const lib = await library(); return lib.documents.find(doc => doc.id === lib.activeId) }
  const click = (name, scope = page) => scope.getByRole('button', { name, exact: true }).click()
  const state = text => badge.filter({ hasText: text }).waitFor()
  const open = async () => { await click('管理文档'); await click('远端 WebDAV', manager); await panel.waitFor() }
  const connect = async (user = username) => {
    await open()
    await click('连接 WebDAV', panel)
    await settings.getByLabel('WebDAV 文件夹地址').fill(base)
    await settings.getByLabel('用户名', { exact: true }).fill(user)
    await settings.getByLabel('应用密码').fill(password)
    await settings.getByLabel('记住地址和用户名').uncheck()
    await click('连接 WebDAV', settings)
    await settings.waitFor({ state: 'hidden' })
    await panel.locator('.dav-bar').waitFor()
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
  const edit = async source => {
    await page.bringToFront()
    await editor.click()
    await editor.fill(source)
    assert.equal(await editor.inputValue(), source)
  }
  const code = async source => {
    await page.waitForFunction(text => document.querySelector('.code-input').value === text, source)
    await state('已同步')
  }
  await page.goto(app)
  await saveSample(page)
  await state('已保存到本地')
  return { page, editor, edit, manager, panel, settings, menu, dialog, badge, library, selected, click, state, open, connect, close, save, compare, focus, code }
}
