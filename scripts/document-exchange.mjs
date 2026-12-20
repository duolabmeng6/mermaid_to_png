import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { launch } from './launch.mjs'
import { pick } from './picker.mjs'

const app = process.env.STUDIO_URL || 'http://localhost:5173'
const browser = await launch()
const errors = []
async function device() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(14000)
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(app)
  const l = selector => page.locator(selector)
  const btn = (name, parent = page) => parent.getByRole('button', { name, exact: true })
  const click = (name, parent) => btn(name, parent).click()
  const editor = l('.code-input')
  const manager = l('.manager[open]')
  const row = manager.locator('tr[aria-current=true]')
  const shot = async name => {
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
  }
  const ready = () => btn('导出 SVG').click({ trial: true })
  const menu = async (id, name) => {
    await l('.diagram .is-node-editable[data-id="' + id + '"]').click({ button: 'right' })
    await page.getByRole('menuitem').filter({ hasText: name }).first().click()
  }
  const download = async name => {
    await click('更多操作', row)
    await click('导出', row)
    const modal = l('.export-review[open]')
    await modal.getByText('1 条节点备注').waitFor()
    await modal.getByText('1 个资料链接').waitFor()
    await shot('document-share')
    const [file] = await Promise.all([page.waitForEvent('download'), click(name, modal)])
    await modal.waitFor({ state: 'hidden' })
    return { name: file.suggestedFilename(), mimeType: 'application/json', buffer: await readFile(await file.path()) }
  }
  const upload = async file => {
    if (!await manager.isVisible()) await click('管理文档')
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), click('导入单份文档')])
    await chooser.setFiles(file)
  }
  await ready()
  return { page, editor, manager, ready, click, btn, l, menu, upload, download, shot }
}

try {
  const a = await device()
  const initial = 'mindmap\n  人事操作说明\n    设备登记\n      提交工号\n      领取设备\n    预约培训'
  const note = '内部测试用备注，地点北楼'
  const link = 'https://example.invalid/area/2'
  await a.editor.fill(initial)
  await pick(a.page.getByRole('combobox', { name: '图表主题' }), 'forest')
  await a.menu('node_2', '备注与链接')
  await a.l('dialog[open] textarea').fill(note)
  await a.l('dialog[open] input[type=url]').fill(link)
  await a.click('保存备注')
  await a.ready()
  await a.menu('node_1', '折叠下级分支')
  await a.click('保存为共享视图')
  const original = await a.editor.inputValue()
  assert.match(original, /:fold:v1/)
  assert.doesNotMatch(original, /node-note/)
  await a.click('管理文档')
  const clean = await a.download('分享可编辑副本')
  const full = await a.download('完整备份')
  assert.equal(JSON.parse(full.buffer).code, original)
  assert.match(clean.name, /分享副本/)
  assert.equal(JSON.parse(clean.buffer).settings.theme, 'forest')
  assert.deepEqual(JSON.parse(clean.buffer).settings, JSON.parse(full.buffer).settings)
  assert.equal(await a.editor.inputValue(), original)
  await a.click('导出全部文档')
  await a.l('.library-transfer[open]').getByText(/节点备注与链接/).waitFor()
  await a.page.keyboard.press('Escape')

  const b = await device()
  for (const file of [clean, full]) {
    await b.upload(file)
    await b.manager.waitFor({ state: 'hidden' })
    await b.l('.diagram .is-branch-folded').waitFor()
    await b.click('展开全部')
    await b.l('.diagram [data-id=node_4]').waitFor()
    await b.ready()
    assert.equal(await b.page.getByRole('combobox', { name: '图表主题' }).getAttribute('value'), 'forest')
    await b.menu('node_2', '备注与链接')
    assert.equal(await b.l('dialog[open] textarea').inputValue(), file === clean ? '' : note)
    assert.equal(await b.l('dialog[open] input[type=url]').inputValue(), file === clean ? '' : link)
    await b.shot(file === clean ? 'received-no-notes' : 'received-full')
    await b.page.keyboard.press('Escape')
  }
  console.log('Clean editable copy and full backup · real import in another profile, folded annotations and theme OK')
  assert.deepEqual(errors, [])
} catch (e) {
  if (process.env.SHOTS) for (const [i, c] of browser.contexts().entries()) {
    await c.pages()[0].screenshot({ path: process.env.SHOTS + '/exchange-error-' + i + '.png' })
  }
  throw e
} finally { await browser.close() }
