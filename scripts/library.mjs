import { pick } from './picker.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'
import { launch } from './launch.mjs'

const offline = process.argv.includes('--offline')
const url = offline ? pathToFileURL('dist/mermaid-studio.html').href : (process.env.STUDIO_URL || 'http://localhost:5173')
const key = 'mermaid-image-studio:documents:v1'
const browser = await launch()
const errors = []
const log = []
const button = (page, name) => page.getByRole('button', { name, exact: true })
async function start(blockStorage = false) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, offline })
  page.setDefaultTimeout(10000)
  page.on('pageerror', e => errors.push(e.message))
  if (blockStorage) await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Denied', 'SecurityError') } })
  })
  if (offline) page.on('request', r => { if (/^https?:/.test(r.url())) log.push(r.url()) })
  // Loading the bundled file on a cold Windows runner can outlast the
  // interaction timeout. Check app readiness separately, as on the web.
  await page.goto(url, offline ? { waitUntil: 'domcontentloaded', timeout: 30000 } : {})
  await page.locator('.render-status.is-valid').waitFor()
  const manager = page.locator('.manager[open]')
  const transfer = page.locator('.library-transfer[open]')
  const edit = page.locator('.code-input')
  const click = name => button(page, name).click()
  const manage = () => click('管理文档')
  const read = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key)
  const shot = async name => {
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
  }
  const download = async name => {
    const scope = name === '导出全部文档' ? manager : transfer
    const [file] = await Promise.all([page.waitForEvent('download'), button(scope, name).click()])
    assert.match(file.suggestedFilename(), /\.mermaid-library\.json$/)
    return JSON.parse(await readFile(await file.path(), 'utf8'))
  }
  const choose = async value => {
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), click('导入全部文档')])
    await picker.setFiles({ name: '整库.mermaid-library.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) })
  }
  return { page, edit, read, click, manage, manager, transfer, download, choose, shot }
}

try {
  if (offline) {
    const zip = unzipSync(await readFile('dist/mermaid-studio.zip'))
    assert.deepEqual(Object.keys(zip), ['mermaid-studio.html'])
    assert.deepEqual(Buffer.from(zip['mermaid-studio.html']), await readFile('dist/mermaid-studio.html'))
  }
  const a = await start()
  await a.page.evaluate(() => {
    localStorage.setItem('mermaid-image-studio:assistant:v1', JSON.stringify({ apiKey: 'never-export-test' }))
    localStorage.setItem('mermaid-image-studio:assistant-prompt:v1', 'never-export-test-prompt')
    sessionStorage.setItem('not-a-document', 'never-export-test')
  })
  const name = a.page.locator('.document-picker input[aria-label="文档名称"]')
  await name.fill('需求评审')
  await name.press('Enter')
  await a.click('新建文档')
  const dialog = a.page.locator('.action-dialog[open]')
  await dialog.getByLabel('文档名称').fill('产品规划')
  await dialog.getByText('脑图', { exact: true }).click()
  await a.click('创建并打开')
  await dialog.waitFor({ state: 'hidden' })
  await pick(a.page.getByLabel('图表主题', { exact: true }), 'dark')
  const code = 'mindmap\n  root((新计划))\n    设计\n    开发\n    验收'
  await a.edit.fill(code)
  await a.manage()
  if (!offline && new URL(url).pathname.startsWith('/mermaid_to_png/')) {
    const link = a.manager.getByRole('link', { name: '下载离线版' })
    const [file] = await Promise.all([a.page.waitForEvent('download'), link.click()])
    assert.equal(file.suggestedFilename(), 'Mermaid 图像工坊.html')
    const html = await readFile(await file.path(), 'utf8')
    assert.ok(html.includes('<script type="module">'))
    assert.doesNotMatch(html, /<script\b[^>]*\bsrc\s*=/i)
    assert.ok(!html.includes('never-export-test'))
    if (process.env.CI) assert.ok(Buffer.from(html).equals(await readFile('dist/mermaid-studio.html')))
    await a.page.route('**/mermaid-studio.zip*', route => route.fulfill({ status: 503 }), { times: 1 })
    await link.click()
    const fallback = a.manager.getByRole('link', { name: '改用 ZIP 下载' })
    const [zip] = await Promise.all([a.page.waitForEvent('download'), fallback.click()])
    const files = unzipSync(await readFile(await zip.path()))
    assert.ok(Buffer.from(html).equals(files['mermaid-studio.html']))
    await a.click('关闭文档管理')
    await a.manage()
    await link.waitFor()
  }
  await a.manager.getByRole('searchbox').fill('评审')
  assert.equal(await a.manager.locator('tbody tr').count(), 1)
  const archive = await a.download('导出全部文档')
  assert.equal(archive.format, 'mermaid-image-studio-library')
  assert.equal(archive.documents.length, 2)
  assert.equal(archive.documents[1].code, code)
  assert.equal(archive.documents[1].settings.theme, 'dark')
  assert.equal(archive.activeId, archive.documents[1].id)
  assert.ok(!JSON.stringify(archive).includes('never-export-test'))
  assert.ok(!archive.trash)
  await a.manager.getByRole('searchbox').fill('')
  await a.shot('manager')
  const review = a.manager.locator('tr').filter({ hasText: '需求评审' })
  await button(review, '更多操作').click()
  await button(review, '删除本地文档').click()
  await a.click('移到回收站')
  await a.click('导出全部文档')
  await a.transfer.waitFor()
  assert.ok(!await a.transfer.getByRole('checkbox').isChecked())
  await a.transfer.getByRole('checkbox').check()
  const full = await a.download('下载 JSON')
  assert.equal(full.documents.length, 1)
  assert.equal(full.trash[0].title, '需求评审')
  await a.page.close()

  // A second, completely independent profile simulates moving to a different machine.
  const b = await start()
  // A fresh profile writes the initial document under an asynchronous lock.
  // Firefox can finish rendering file:// before that write has committed.
  await b.page.waitForFunction(k => localStorage.getItem(k) !== null, key)
  await b.manage()
  const before = await b.read()
  assert.equal(before.documents.length, 1)
  assert.equal(before.activeId, before.documents[0].id)
  await b.choose({ ...archive, activeId: 'missing' })
  await b.manager.getByText(/未导入任何内容/).waitFor()
  assert.deepEqual(await b.read(), before)
  await b.choose(archive)
  await b.transfer.waitFor()
  await b.transfer.getByText('替换本地文档', { exact: false }).click()
  assert.ok(await button(b.transfer, '确认替换').isDisabled())
  await b.page.keyboard.press('Escape')
  await b.transfer.waitFor({ state: 'detached' })
  assert.deepEqual(await b.read(), before)
  await b.choose(archive)
  await b.transfer.waitFor()
  await b.shot('merge')
  await b.click('合并导入')
  await b.transfer.waitFor({ state: 'detached' })
  const merged = await b.read()
  assert.equal(merged.documents.length, 3)
  assert.equal(merged.activeId, before.activeId)
  await b.choose(archive)
  await b.transfer.getByText(/跳过 2 份/).waitFor()
  await b.click('合并导入')
  await b.transfer.waitFor({ state: 'detached' })
  assert.deepEqual(await b.read(), merged)
  await b.choose(archive)
  await b.transfer.getByText('替换本地文档', { exact: false }).click()
  await b.transfer.getByRole('checkbox').check()
  await b.shot('replace')
  const safety = await b.download('先导出本地副本')
  assert.deepEqual(safety.documents, merged.documents)
  await b.click('确认替换')
  await b.transfer.waitFor({ state: 'detached' })
  const copy = await b.read()
  assert.equal(copy.activeId, copy.documents[1].id)
  assert.notEqual(copy.activeId, archive.activeId)
  const fields = doc => { const { id, ...rest } = doc; return rest }
  assert.deepEqual(copy.documents.map(fields), archive.documents.map(fields))
  await b.choose(full)
  await b.click('合并导入')
  await b.transfer.waitFor({ state: 'detached' })
  assert.equal((await b.read()).trash.length, 1)
  await b.click('关闭文档管理')
  await b.page.reload()
  await b.page.locator('.render-status.is-valid').waitFor()
  assert.equal(await b.edit.inputValue(), code)
  assert.equal(await b.page.getByLabel('图表主题', { exact: true }).getAttribute('value'), 'dark')
  await b.page.locator('.diagram svg').first().waitFor()
  if (offline) {
    await b.click('导出 PNG')
    const link = b.page.locator('.png-preview-dialog[open] a[download]')
    const [png] = await Promise.all([b.page.waitForEvent('download'), link.click()])
    assert.equal((await readFile(await png.path())).toString('hex', 0, 8), '89504e470d0a1a0a')
    await b.page.close()
  }
  const restricted = await start(true)
  await restricted.page.locator('.save-status').filter({ hasText: '文档只在本页保留' }).waitFor()
  await restricted.manage()
  await restricted.choose(archive)
  await restricted.click('合并导入')
  await restricted.transfer.waitFor({ state: 'detached' })
  const copyInMemory = await restricted.download('导出全部文档')
  assert.equal(copyInMemory.documents.length, 3)
  assert.equal(copyInMemory.documents[2].code, code)
  await restricted.click('关闭文档管理')
  assert.match(await restricted.page.locator('.save-status').textContent(), /只在本页保留/)
  assert.deepEqual(errors, [])
  assert.deepEqual(log, [])
  console.log(offline ? 'Standalone offline HTML' : 'Web app', '· export all, privacy, merge, deduplication, replace, trash and reload OK')
} finally { await browser.close() }
