import { saveSample } from './save-sample.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pick } from './picker.mjs'
import { studio } from './studio.mjs'
import { base, calls, password, server, storeDoc, username, storedDoc } from './dav-fixture.mjs'

const tree = [
  'mindmap', '  退款', '    审核', '      主管复核', '      客服处理',
  '    完成', '      退款成功', '      短信通知', '    驳回', '      材料补充', '      超时关闭',
  '    账务', '      入账', '      对账',
].join('\n')
const title = '退款进度'
const name = title + '.md'
try {
  await studio(async ({ page, editor, nodes, node, ready, button, exportSvg, shot }) => {
    page.setDefaultTimeout(15000)
    await ready()
    await saveSample(page)
    const { settings } = await page.evaluate(() => JSON.parse(localStorage.getItem('mermaid-image-studio:documents:v1')).documents[0])
    storeDoc(name, { title, code: tree, settings })
    await button('选择文档').click()
    await button('连接 WebDAV').click()
    const dialog = page.locator('.system-settings[open]')
    await dialog.getByLabel('WebDAV 文件夹地址').fill(base)
    await dialog.getByLabel('用户名', { exact: true }).fill(username)
    await dialog.getByLabel('应用密码', { exact: true }).fill(password)
    await dialog.getByRole('button', { name: '连接 WebDAV' }).click()
    await page.getByRole('option', { name: title }).click()
    await node('node_12').waitFor()
    await ready()
    const fold = async id => {
      await node(id).click({ button: 'right' })
      await page.getByRole('menuitem').filter({ hasText: '折叠下级分支' }).click()
      await node(id).and(page.locator('.is-branch-folded')).waitFor()
      await ready()
    }
    const download = async trigger => {
      const [file] = await Promise.all([page.waitForEvent('download'), trigger.click()])
      return readFile(await file.path())
    }
    const png = async () => {
      await button('导出 PNG').click()
      const modal = page.locator('.png-preview-dialog[open]')
      const file = await download(modal.locator('a[download]'))
      await modal.getByRole('button', { name: '关闭' }).click()
      return file
    }
    const svg = async expected => {
      const image = (await download(exportSvg)).toString()
      assert.equal((image.match(/<g[^>]*class="[^"]*\bmindmap-node\b/g) ?? []).length, expected)
      assert.equal(image.includes('主管复核'), expected === 13)
    }
    const fullPng = await png()
    await fold('node_1')
    const scope = page.getByRole('combobox', { name: '脑图导出范围' })
    assert.equal(await scope.innerText(), '完整脑图 13 个节点')
    assert.equal(await nodes.count(), 11)
    assert.equal(await editor.inputValue(), tree)
    await svg(13)
    assert.deepEqual(await png(), fullPng)
    await scope.click()
    await shot('mindmap-scope')
    assert.ok(await page.locator('.fold-notice .option-label').evaluateAll(elements =>
      elements.every(el => el.scrollWidth <= el.clientWidth)))
    await page.getByRole('option', { name: '当前视图 11 个节点' }).click()
    await svg(11)
    assert.ok(!(await png()).equals(fullPng))
    const search = page.getByLabel('查找节点')
    await page.locator('.preview-stage').press('Control+f')
    await page.locator('.node-search input:focus').waitFor()
    await search.fill('主管复核')
    await search.press('Enter')
    await node('node_2').filter({ hasText: '主管复核' }).waitFor()
    await ready()
    assert.equal(await node('node_2').getAttribute('aria-pressed'), 'true')
    await search.press('Escape')
    assert.ok(await node('node_2').evaluate(el => el === document.activeElement))
    await button('恢复折叠').click()
    await scope.waitFor()
    await ready()
    assert.equal(await nodes.count(), 11)
    await editor.press('Control+s')
    await page.locator('.save-status').filter({ hasText: '已同步' }).waitFor()
    assert.equal(await editor.inputValue(), tree)
    assert.ok(!calls.includes('PUT'))
    console.log('Fold · local view, 13 vs 11 nodes, PNG and SVG, hidden search and no uploads OK')
    await button('保存为共享视图').click()
    await editor.press('Control+s')
    await page.waitForFunction(() => document.querySelector('.save-status').textContent.includes('已同步'))
    assert.equal(calls.filter(m => m === 'PUT').length, 1)
    const shared = storedDoc(name).code
    assert.match(shared, /mermaid-image-studio:fold:v1/)
    await page.reload()
    await page.getByText('共享视图', { exact: true }).waitFor()
    await ready()
    assert.equal(await nodes.count(), 11)
    await button('展开全部').click()
    await node('node_12').waitFor()
    await ready()
    assert.equal(await editor.inputValue(), shared)
    await button('保存为共享视图').click()
    assert.equal(await editor.inputValue(), tree)
    console.log('Fold · explicit sharing, legacy folded file reload and reversible expansion OK')
  })
} finally { server.close() }

await studio(async ({ page, editor, load, nodes, inline, button, ready, shot }) => {
  const plan = 'mindmap\n  root((季度计划))\n    上海\n      招聘\n      培训\n    北京\n      物料\n      策划\n    深圳\n      发布会\n      复盘\n    成都\n      渠道\n      试点'
  const zoom = page.getByLabel('预览缩放', { exact: true })
  const label = text => nodes.filter({ hasText: text })
  const verify = async (name, shotName) => {
    await label(new RegExp('^' + name + '$')).waitFor()
    await ready()
    assert.equal(await nodes.count(), 9)
    for (const city of ['上海', '成都']) {
      await label(city).and(page.locator('.is-branch-folded')).waitFor()
    }
    assert.equal(await zoom.getAttribute('value'), '0.75')
    assert.equal(await editor.inputValue(), plan.replace('物料', name))
    if (shotName) {
      if (shotName !== 'fold-renamed') await label(name).and(page.locator('[aria-pressed=true]')).waitFor()
      await shot(shotName)
    }
  }
  await load(plan)
  for (const city of ['上海', '成都']) {
    await label(city).click({ button: 'right' })
    await page.getByRole('menuitem', { name: /折叠下级分支/ }).click()
    await label(city).and(page.locator('.is-branch-folded')).waitFor()
    await ready()
  }
  await pick(zoom, '0.75')
  await label('物料').dblclick()
  await inline.fill('宣传物料')
  await inline.press('Enter')
  await verify('宣传物料', 'fold-renamed')
  await button('撤销上一步操作').click()
  await verify('物料', 'fold-undo')
  await button('重做上一步操作').click()
  await verify('宣传物料', 'fold-redo')
  // Toolbar navigation keeps focus on the button. From the canvas the
  // same renamed leaf must remain the keyboard target after both commands.
  await label('宣传物料').focus()
  await page.keyboard.press('Control+z')
  await verify('物料')
  await label('物料').and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Control+Shift+z')
  await verify('宣传物料')
  await label('宣传物料').and(page.locator(':focus')).waitFor()
  await editor.press('Control+z')
  await verify('物料')
  await editor.press('Control+Shift+z')
  await verify('宣传物料')
  console.log('Fold · undo and redo a renamed node without expanding siblings or changing the saved view OK')
})
