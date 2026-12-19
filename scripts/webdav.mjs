import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { launch } from './launch.mjs'

// A second port exercises the browser's real preflight and exposed-header rules.
// This fixture only holds temporary documents in memory.
const app = process.env.STUDIO_URL || 'http://localhost:5173'
const origin = new URL(app).origin
const username = '测试用户'
const password = 'only-in-this-test'
const auth = 'Basic ' + Buffer.from(username + ':' + password).toString('base64')
const files = new Map()
const calls = []
const folder = '/dav/'
const docName = '流程 1.mermaid-studio.json'
const archiveName = '迁移.mermaid-library.json'
let version = 0
let conflict = false
let malformed = false
function store(name, source) {
  files.set(name, { source, etag: '"' + ++version + '"' })
}
function item(href, file, extra = '', code = 200) {
  return '<d:response><d:href>' + href + '</d:href><d:propstat><d:prop><d:resourcetype>' + extra +
    '</d:resourcetype><d:getetag>' + (file?.etag || '') + '</d:getetag><d:getcontentlength>' +
    Buffer.byteLength(file?.source || '') + '</d:getcontentlength><d:getlastmodified>Tue, 06 Jan 2026 10:00:00 GMT</d:getlastmodified>' +
    '</d:prop><d:status>HTTP/1.1 ' + code + ' Test</d:status></d:propstat></d:response>'
}
function listing() {
  return '<?xml version="1.0" encoding="UTF-8"?><d:multistatus xmlns:d="DAV:">' +
    item(folder, null, '<d:collection/>') + item(folder + 'other.json') +
    item(folder + 'dir.mermaid-library.json', null, '<d:collection/>') +
    item(folder + 'private.mermaid-studio.json', null, '', 403) +
    item('/other/ignored.mermaid-studio.json') + item(folder + 'sub/nested.mermaid-library.json') +
    item('https://example.invalid/dav/ignored.mermaid-library.json') +
    [...files].map(([name, file]) => item(folder + encodeURIComponent(name), file)).join('') +
    '</d:multistatus>'
}
const server = createServer(async (req, res) => {
  const { method, headers, url } = req
  calls.push(method)
  const end = (status, body) => { res.writeHead(status); res.end(body) }
  if (headers.origin !== origin || !url.startsWith(folder)) return end(403)
  res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Depth, Content-Type, If-Match, If-None-Match')
  res.setHeader('Access-Control-Allow-Methods', 'OPTIONS, PROPFIND, GET, PUT, DELETE')
  res.setHeader('Access-Control-Expose-Headers', 'ETag')
  if (method === 'OPTIONS') return end(204)
  if (headers.authorization !== auth) return end(401, 'private auth details')
  let body = ''
  req.setEncoding('utf8')
  for await (const piece of req) body += piece
  const name = decodeURIComponent(url.slice(folder.length))
  if (method === 'PROPFIND' && !name && headers.depth === '1' && body.includes('getetag')) {
    res.setHeader('Content-Type', 'application/xml')
    return end(207, malformed ? '<html>Login</html>' : listing())
  }
  if (!name || name.includes('/')) return end(403)
  const file = files.get(name)
  if (method === 'GET' && file) {
    if (file.etag) res.setHeader('ETag', file.etag)
    return end(200, file.source)
  }
  if (method === 'PUT' || method === 'DELETE') {
    if (conflict) { conflict = false; return end(412) }
    if (file ? !file.etag || file.etag !== headers['if-match'] : headers['if-none-match'] !== '*') return end(412)
    if (method === 'PUT') store(name, body)
    else files.delete(name)
    return end(file ? 204 : 201)
  }
  end(404)
})
const browser = await launch()
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port + folder
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(10000)
  const panel = page.locator('.dav-panel')
  const dialog = panel.locator('.dav-dialog[open]')
  const row = name => panel.locator('.remote-row').filter({ hasText: name })
  const click = (name, scope = page) => scope.getByRole('button', { name, exact: true }).click()
  const wait = text => panel.getByText(text, { exact: true }).waitFor()
  const editor = page.locator('.code-input')
  const open = async () => { await click('管理文档'); await click('WebDAV'); await panel.waitFor() }
  const original = 'graph TD\nA[申请] --> B[客服审核]'
  const edited = original + ' --> C[主管审核]'
  const filename = dialog.getByLabel('远端文件名', { exact: true })
  const login = panel.getByLabel('应用密码', { exact: true })
  const storage = () => page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
  const upload = async (name, all = false) => {
    await click('上传到 WebDAV')
    if (all) await click('全部文档', dialog)
    await filename.fill(name)
    await click('上传', dialog)
  }
  await page.goto(app)
  await page.locator('.render-status.is-valid').waitFor()
  await editor.fill(original)
  await open()
  assert.deepEqual(calls, [])
  const address = panel.getByLabel('WebDAV 文件夹地址')
  await address.fill(base.slice(0, -1))
  await panel.getByLabel('用户名', { exact: true }).fill(username)
  await panel.getByRole('checkbox').check()
  await login.fill('incorrect')
  await click('连接 WebDAV')
  await panel.getByText(/401.*认证失败/).waitFor()
  assert.ok(!(await panel.innerText()).includes('private auth details'))
  assert.ok(!(await storage()).includes(base))
  await login.fill(password)
  malformed = true
  await click('连接 WebDAV')
  await panel.getByText(/目录响应无效/).waitFor()
  malformed = false
  await click('连接 WebDAV')
  await wait('这里还没有工坊文档')
  assert.ok(calls.includes('OPTIONS'))
  assert.equal(await panel.locator('.remote-row').count(), 0)
  assert.ok((await storage()).includes(base))
  assert.ok(!(await storage()).includes(password))
  await upload('流程 1')
  await wait('已上传到 WebDAV。')
  const row1 = row('流程 1')
  await row1.waitFor()
  const first = files.get(docName)
  assert.equal(JSON.parse(first.source).code, original)
  await upload('流程 1')
  await dialog.getByText(/同名文件/).waitFor()
  assert.equal(files.get(docName), first)
  assert.equal(calls.filter(m => m === 'PUT').length, 1)
  await click('取消', dialog)
  await upload('迁移', true)
  const archive = row('迁移')
  await archive.waitFor()
  const archived = files.get(archiveName).source
  assert.equal(JSON.parse(archived).documents[0].code, original)
  for (const value of [username, password, base]) assert.ok(!archived.includes(value))
  const search = page.getByRole('searchbox', { name: '搜索远端文件' })
  await search.fill('迁移')
  assert.equal(await panel.locator('.remote-row').count(), 1)
  await search.fill('')
  await click('查看', row1)
  assert.equal(await dialog.locator('pre').textContent(), original)
  const [download] = await Promise.all([page.waitForEvent('download'), click('下载文件', dialog)])
  assert.equal(download.suggestedFilename(), docName)
  assert.equal(await readFile(await download.path(), 'utf8'), first.source)
  await click('导入为新文档', dialog)
  await page.locator('.manager').waitFor({ state: 'hidden' })
  assert.equal(await editor.inputValue(), original)
  await editor.fill(edited)
  await open()
  await click('更新', row1)
  await click('确认更新', dialog)
  await wait('远端文件已更新。')
  assert.equal(JSON.parse(files.get(docName).source).code, edited)
  await click('更新', row1)
  await dialog.waitFor()
  const another = files.get(docName)
  another.source = first.source // a second client wrote to a server that reused an ETag
  const puts = calls.filter(m => m === 'PUT').length
  await click('确认更新', dialog)
  await dialog.getByText(/远端文件已变化/).waitFor()
  assert.equal(calls.filter(m => m === 'PUT').length, puts)
  await click('取消', dialog)
  await click('删除', row1)
  await click('取消', dialog)
  assert.ok(!calls.includes('DELETE'))
  await click('删除', row1)
  conflict = true
  await click('确认删除', dialog)
  await dialog.getByText(/412.*已变化/).waitFor()
  assert.equal(files.get(docName), another)
  await click('取消', dialog)
  await click('删除', row1)
  await click('确认删除', dialog)
  await wait('已删除远端文件，本地文档不变。')
  await row1.waitFor({ state: 'detached' })
  assert.ok(!files.has(docName))
  assert.equal(await editor.inputValue(), edited)
  files.get(archiveName).etag = ''
  await click('刷新', panel)
  await click('删除', archive)
  await panel.getByText(/未提供强 ETag/).waitFor()
  await click('查看', archive)
  await click('导入全部文档', dialog)
  await page.locator('.library-transfer[open]').waitFor()
  await click('合并导入')
  await page.locator('.library-transfer').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.manager tbody tr').count(), 2)
  assert.equal(await editor.inputValue(), edited)
  const count = calls.length
  await page.reload()
  await open()
  await login.waitFor()
  assert.equal(await address.inputValue(), base)
  assert.equal(await login.inputValue(), '')
  assert.equal(calls.length, count)
  await panel.getByRole('checkbox').uncheck()
  assert.ok(!(await storage()).includes(base))
  await login.fill(password)
  await click('连接 WebDAV')
  await click('断开连接')
  assert.equal(await login.inputValue(), '')
  assert.ok(!(await storage()).includes(password))
  assert.deepEqual(errors, [])
  console.log('WebDAV · CORS, authentication, filtering, CRUD, conflicts, transfer and password isolation OK')
} finally {
  await browser.close()
  server.close()
}
