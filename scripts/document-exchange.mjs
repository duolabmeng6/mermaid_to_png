import { saveSample } from './save-sample.mjs'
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
  await saveSample(page)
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

  const library = () => b.page.evaluate(() => JSON.parse(localStorage.getItem('mermaid-image-studio:documents:v1')))
  const length = async () => (await library()).documents.length
  const selected = b.l('.document-title input')
  const prompt = b.l('.action-dialog[open]')
  const btnExisting = b.btn('打开已有', prompt)
  const source = 'flowchart LR\r\nA[登记] --> B[审核]'
  const raw = { name: '出差报销.mmd', mimeType: 'text/plain', buffer: Buffer.from('\uFEFF' + source) }
  const originalCount = await length()
  await b.upload(raw)
  await b.manager.waitFor({ state: 'hidden' })
  await b.l('.diagram [data-id=B]').filter({ hasText: '审核' }).waitFor()
  assert.equal(await selected.inputValue(), '出差报销')
  assert.equal((await library()).documents.at(-1).code, source)
  assert.equal(await length(), originalCount + 1)
  await b.upload(raw)
  await btnExisting.waitFor()
  await b.shot('import-same')
  await btnExisting.click()
  await b.manager.waitFor({ state: 'hidden' })
  assert.equal(await length(), originalCount + 1)
  const theme = b.page.getByRole('combobox', { name: '图表主题' })
  await pick(theme, 'forest')
  await b.ready()
  await b.upload({ ...raw, buffer: Buffer.from(source.replace('\r\n', '\n')) })
  await btnExisting.waitFor()
  assert.match(await prompt.innerText(), /仅换行格式不同/)
  await b.shot('import-code-theme')
  await btnExisting.click()
  await b.manager.waitFor({ state: 'hidden' })
  assert.equal(await theme.getAttribute('value'), 'forest')
  assert.equal((await library()).documents.at(-1).code, source)
  assert.equal(await length(), originalCount + 1)
  await b.upload(raw)
  await b.click('另存副本', prompt)
  await b.manager.waitFor({ state: 'hidden' })
  assert.equal(await selected.inputValue(), '出差报销 副本')
  assert.equal(await theme.getAttribute('value'), 'default')
  assert.equal(await length(), originalCount + 2)
  await b.upload(raw)
  await b.click('打开已有', prompt)
  await b.manager.waitFor({ state: 'hidden' })
  assert.equal(await selected.inputValue(), '出差报销')
  assert.equal(await length(), originalCount + 2)
  const two = ['# 登记', '~~~mermaid', source, '~~~', '# 入账', '~~~mermaid', 'graph LR\nC --> D', '~~~'].join('\n')
  await b.upload({ ...raw, name: '出差报销.MD', buffer: Buffer.from(two) })
  await b.manager.waitFor({ state: 'hidden' })
  await b.l('.thumbnail-card').nth(1).waitFor()
  await b.ready()
  assert.equal(await selected.inputValue(), '出差报销 2')
  assert.equal((await library()).documents.find(doc => doc.title === '出差报销').code, source)
  await b.shot('import-markdown')
  await b.upload({ ...raw, name: '错误编码.mermaid', buffer: Buffer.from([0xff, 0xfe, 0x20]) })
  await b.manager.getByRole('alert').filter({ hasText: 'UTF-8' }).waitFor()
  assert.equal(await length(), originalCount + 3)
  const accept = await b.l('.document-bar > input[type=file]').getAttribute('accept')
  for (const suffix of ['.json', '.mmd', '.mermaid', '.md', '.markdown']) assert.ok(accept.split(',').includes(suffix))
  console.log('Markdown and Mermaid import · same document, distinct copy, same title, BOM, line endings and invalid UTF-8 OK')
  const cases = (await readFile('docs/roadmap/CASES.md','utf8')).replaceAll('\r\n','\n').split(/^## F[123] ·/m).slice(1,4)
    .map(section => section.match(/^(`{3,4})(?:markdown|text)\n([\s\S]*?)\n\1$/m)[2])
  for (const png of [false, true]) {
    const from = await device()
    const to = await device()
    for (const code of cases) {
      const expected = code.match(/```mermaid\n([\s\S]*?)\n```/)?.[1] ?? code
      await from.editor.fill(code)
      await from.ready()
      if (code.startsWith('mindmap')) {
        await from.menu('node_2', '备注与链接')
        await from.l('dialog[open] textarea').fill('隐藏备注')
        await from.click('保存备注')
        await from.ready()
        await from.menu('node_1', '折叠下级分支')
        await from.click('保存为共享视图')
        await from.ready()
      }
      await from.click(png ? '导出 PNG' : '修改导出文件名')
      await from.l('dialog[open]').getByLabel('包含可编辑源码').check()
      const [d] = await Promise.all([from.page.waitForEvent('download'), from.click(png ? '下载可编辑 PNG' : '下载 SVG')])
      if (png) await from.page.keyboard.press('Escape')
      const file = { name: d.suggestedFilename(), mimeType: png ? 'image/png' : 'image/svg+xml', buffer: await readFile(await d.path()) }
      const xml = file.buffer.toString()
      const metadata = xml.match(/<metadata id="mermaid-image-studio-document">([^<]+)<\/metadata>/)
      const key = Buffer.from('iTXtmermaid-image-studio-document' + '\0'.repeat(5))
      const at = file.buffer.indexOf(key)
      if (png) assert.ok(at > 0)
      const payload = JSON.parse(png ? file.buffer.subarray(at + key.length, at + 4 + file.buffer.readUInt32BE(at-4))
        : Buffer.from(metadata[1], 'base64'))
      assert.doesNotMatch(JSON.stringify(payload), /隐藏备注|第二图专用|这段正文|node-note|flow-note/)
      assert.equal(payload.code.trim(), expected)
      await to.upload(file)
      await to.manager.waitFor({state:'hidden'})
      await to.ready()
      assert.equal((await to.editor.inputValue()).trim(), expected)
      await to.upload(file)
      await to.click('另存副本', to.l('.action-dialog[open]'))
      await to.manager.waitFor({state:'hidden'})
      assert.equal((await to.editor.inputValue()).trim(), expected)
      await to.editor.fill(expected + '\n%% 继续编辑')
      await to.editor.press('Control+z')
      assert.equal((await to.editor.inputValue()).trim(), expected)
      const bad = png ? file.buffer.subarray(0, -2) : xml.replace(metadata[0], metadata[0] + metadata[0])
      await to.upload({...file, buffer:Buffer.from(bad)})
      await to.page.getByText(png ? /PNG 文件损坏/ : /找不到唯一的工坊源码包/).waitFor()
      assert.equal((await to.editor.inputValue()).trim(), expected)
      await to.page.keyboard.press('Escape')
    }
    await from.page.close()
    await to.page.close()
    console.log(png ? 'PNG' : 'SVG', 'F1–F3 isolated round trips, duplicates and invalid files OK')
  }
  assert.deepEqual(errors, [])
} catch (e) {
  if (process.env.SHOTS) for (const [i, c] of browser.contexts().entries()) {
    await c.pages()[0].screenshot({ path: process.env.SHOTS + '/exchange-error-' + i + '.png' })
  }
  throw e
} finally { await browser.close() }
