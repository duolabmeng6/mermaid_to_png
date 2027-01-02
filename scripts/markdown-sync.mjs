import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { marked } from 'marked'
import { launch } from './launch.mjs'
import { pick } from './picker.mjs'
import { syncDevice } from './sync-device.mjs'
import { base, files, metaName, options, password, requests, server, store, username } from './dav-fixture.mjs'

const title = '退款流程'
const name = title + '.md'
const meta = metaName(name)
const example = file => readFile(new URL('../docs/examples/' + file, import.meta.url), 'utf8')
// Git may check this fixture out with CRLF. Marked and the textarea expose LF.
const markdown = (await example(name)).replaceAll('\r\n', '\n')
const code = marked.lexer(markdown).find(token => token.type === 'code' && token.lang === 'mermaid').text
const fence = '\x60\x60\x60'
const block = text => fence + 'mermaid\n' + text + '\n' + fence + '\n'
const get = path => files.get(path).source
const puts = () => requests.filter(r => r.method === 'PUT')
const browser = await launch()
const errors = []
try {
  store('旧稿.mermaid-studio.json', '{"format":"mermaid-image-studio-document","code":"旧内容"}')
  store('日记.md', '# 日记\n\n独立笔记')
  const untouched = [...files.entries()]
  const a = await syncDevice(browser, errors)
  await a.edit(code)
  await a.page.locator('.document-title input').fill(title)
  await a.connect()
  assert.equal(await a.panel.locator('.remote-row').count(), 0)
  await a.click('关联当前文档', a.panel)
  if (process.env.SHOTS) await a.dialog.screenshot({ path: process.env.SHOTS + '/dav-file-pair.png' })
  const field = a.dialog.getByLabel('远端文件名')
  for (const taken of ['日记', '旧稿']) {
    await field.fill(taken)
    await a.click('上传并关联', a.dialog)
    await a.dialog.getByText(/同名文件/).waitFor()
  }
  assert.equal(puts().length, 0)
  await field.fill(title)
  const pair = a.dialog.getByRole('group', { name: '文档文件' })
  assert.deepEqual(await pair.locator('.filename').allTextContents(), [name, meta])
  assert.ok(await pair.evaluate(el => el.scrollWidth <= el.clientWidth))
  // A failed second PUT must not look like a completed upload. A retry
  // checks the first file and only creates the missing Markdown.
  options.before = (method, path) => {
    if (method === 'PUT' && path === name) {
      options.before = undefined
      options.conflict = true
    }
  }
  await a.click('上传并关联', a.dialog)
  await a.dialog.getByRole('alert').filter({ hasText: /412/ }).waitFor()
  assert.ok(files.has(meta) && !files.has(name))
  assert.equal((await a.selected()).sync, undefined)
  await a.click('上传并关联', a.dialog)
  await a.state('已同步')
  assert.deepEqual(puts().map(r => r.name), [meta, name, name])
  assert.ok(puts().every(r => r.none === '*' && !r.match))
  assert.match(puts()[0].type, /^application\/json/)
  assert.match(puts()[2].type, /^text\/markdown/)
  assert.equal(get(name), block(code))
  const tokens = marked.lexer(get(name))
  assert.deepEqual(tokens.filter(t => t.type === 'code').map(t => [t.lang, t.text]), [['mermaid', code]])
  const config = JSON.parse(get(meta))
  assert.equal(config.title, title)
  assert.equal(config.source, 'mermaid')
  assert.equal(config.settings.theme, 'indigo')
  for (const value of [code, '提交退款申请', '"code"', '"apiKey"', '"sync"', base, username, password]) {
    assert.ok(!get(meta).includes(value))
  }
  assert.equal(get(name), markdown)
  assert.deepEqual(config, JSON.parse(await example(meta)))
  console.log('Markdown · unrelated files, interrupted creation, safe retry, exact UTF-8 source, MIME and config OK')

  const b = await syncDevice(browser, errors)
  await b.connect()
  assert.equal(await b.panel.locator('.remote-row').count(), 1)
  await b.click('打开编辑', b.panel)
  await b.code(code)
  assert.equal((await b.selected()).sync.name, name)
  const text = code.replace('客服审核', '主管审核')
  const firstTag = files.get(name).etag
  const configTag = files.get(meta).etag
  await b.edit(text)
  await b.state('待同步')
  await b.save()
  assert.equal(puts().length, 4)
  assert.equal(puts().at(-1).match, firstTag)
  assert.equal(get(name), block(text))
  assert.equal(files.get(meta).etag, configTag)

  await a.focus()
  await a.code(text)
  const savedTag = files.get(name).etag
  await pick(a.page.getByRole('combobox', { name: '图表主题' }), 'forest')
  await a.click('图片排版 设置')
  await a.click('紧凑')
  await a.state('待同步')
  await a.save('Meta')
  assert.equal(puts().length, 5)
  assert.equal(puts().at(-1).match, configTag)
  assert.equal(files.get(name).etag, savedTag)
  assert.equal(JSON.parse(get(meta)).settings.theme, 'forest')
  assert.equal(JSON.parse(get(meta)).settings.nodeSizing.nodeSpacing, 30)
  console.log('Markdown · two devices, independent If-Match per file, text only and theme only OK')

  // Native diagrams, including YAML lists, travel inside a single Mermaid fence.
  for (const source of ['yaml\n附件:\n  - 发票\n  - 行程单', 'json\n{"金额": 350}', 'agentflow LR\n  A[整理单据] --> B[复核发票]', text]) {
    await a.edit(source)
    await a.state('待同步')
    await a.save()
    assert.equal(get(name), block(source))
    await b.focus()
    await b.code(source)
  }

  // A third-party Markdown editor changes just the .md file.
  const amended = text.replace('补充材料', '补充凭证')
  const windows = block(amended).replaceAll('\n', '\r\n')
  store(name, windows)
  await b.focus()
  await b.code(amended)
  assert.equal((await b.selected()).settings.theme, 'forest')
  assert.equal((await b.selected()).settings.nodeSizing.nodeSpacing, 30)
  assert.equal((await b.selected()).code, amended.replaceAll('\n', '\r\n'))
  await b.editor.evaluate(input => {
    const position = input.value.indexOf('凭证')
    input.focus()
    input.setSelectionRange(position, position + 2)
  })
  await b.page.keyboard.insertText('票据')
  await b.state('待同步')
  await b.save()
  assert.equal(get(name), windows.replace('凭证', '票据'))
  console.log('Markdown · external Windows line endings survive the browser editor and WebDAV upload OK')
  const article = '# 退款操作手册\n\n' + get(name).replaceAll('\r\n', '\n') +
    '\n## 退款通知\n\n' + block('sequenceDiagram\n客服->>用户: 已退款')
  store(name, article)
  await a.focus()
  await a.code(article)
  const revised = article.replace('退款操作手册', '售后操作手册')
  await a.edit(revised)
  await a.state('待同步')
  await a.save()
  assert.equal(get(name), revised)
  assert.equal(JSON.parse(get(meta)).source, 'markdown')
  assert.equal(marked.lexer(get(name)).filter(t => t.type === 'code' && t.lang === 'mermaid').length, 2)
  await b.focus()
  await b.code(revised)
  for (const [path, file] of untouched) assert.equal(files.get(path), file)
  console.log('Markdown · external code edits, added headings and additional Mermaid diagram preserved across devices OK')

  // The editor has written Markdown when a different device wins the
  // configuration race. It must not acknowledge this mixed pair as synced.
  const local = revised.replace('补充票据', '上传收据')
  await b.edit(local)
  await pick(b.page.getByRole('combobox', { name: '图表主题' }), 'default')
  await b.state('待同步')
  const externalTitle = '另一端刚刚改了标题'
  options.before = (method, path) => {
    if (method === 'PUT' && path === meta) {
      options.before = undefined
      store(meta, JSON.stringify({ ...JSON.parse(get(meta)), title: externalTitle }))
    }
  }
  await b.editor.press('Control+s')
  await b.state('版本冲突')
  assert.equal(get(name), local)
  assert.equal(JSON.parse(get(meta)).title, externalTitle)
  assert.equal((await b.selected()).settings.theme, 'default')
  assert.equal((await b.selected()).title, title)
  assert.deepEqual(errors, [])
  console.log('Markdown · a concurrent edit between the two writes preserves both changes and requires review OK')
} finally {
  await browser.close()
  server.close()
}
