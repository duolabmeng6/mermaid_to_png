import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { studio } from './studio.mjs'

await studio(async ({page, editor, load, ready, button}) => {
  const cases = JSON.parse(await readFile('scripts/layout-lab/f4.json','utf8'))
  const requests = []
  page.on('request', request => requests.push(request.url()))
  await load(cases[2])
  if (new URL(page.url()).pathname.startsWith('/mermaid_to_png/')) {
    const resources = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name))
    assert.ok(!resources.some(url => /\/adapter-[^/]+\.js/.test(url)), 'ELK was loaded before selection')
  }
  await button('图片排版 设置').click()
  const group = page.getByRole('group', {name: '流程图排版引擎'})
  const standard = group.getByRole('button', {name: '新版标准', exact:true})
  const elk = group.getByRole('button', {name: 'ELK', exact:true})
  assert.equal(await standard.getAttribute('aria-pressed'),'true')
  const before = await page.locator('.diagram svg').getAttribute('id')
  await elk.click()
  await page.waitForFunction(id => document.querySelector('.diagram svg')?.id !== id, before)
  await ready()
  assert.equal(await elk.getAttribute('aria-pressed'),'true')
  assert.equal(await editor.inputValue(),cases[2])
  assert.ok(requests.some(url => /(?:adapter|elk-worker)/i.test(url)), 'ELK engine was not loaded')
  let current = await page.locator('.diagram svg').getAttribute('id')
  await button('手绘').click()
  await page.waitForFunction(id => document.querySelector('.diagram svg')?.id !== id, current)
  await ready()
  assert.ok(await page.locator('.diagram g.node[data-id="A"] > g > path').count() >= 2)
  current = await page.locator('.diagram svg').getAttribute('id')
  await button('标准').click()
  await page.waitForFunction(id => document.querySelector('.diagram svg')?.id !== id, current)
  await ready()
  await page.waitForFunction(() => {
    const library = JSON.parse(localStorage.getItem('mermaid-image-studio:documents:v1') || 'null')
    return library?.documents.find(doc => doc.id === library.activeId)?.settings.nodeSizing.engine === 'elk'
  })
  await page.reload()
  await ready()
  await button('图片排版 设置').click()
  assert.equal(await elk.getAttribute('aria-pressed'),'true')
  assert.equal(await editor.inputValue(),cases[2])
  const after = await page.locator('.diagram svg').getAttribute('id')
  await standard.click()
  await page.waitForFunction(id => document.querySelector('.diagram svg')?.id !== id, after)
  await ready()
  assert.equal(await standard.getAttribute('aria-pressed'),'true')
  const explicit = '---\nconfig:\n  layout: elk\n---\n' + cases[2]
  await load(explicit)
  await group.getByText('由源码指定 · elk，请在源码中修改', {exact:true}).waitFor()
  assert.equal(await editor.inputValue(),explicit)
  const legacy = explicit.replace('layout: elk', 'layout: dagre')
  await load(legacy)
  await group.getByText('源码指定 dagre · 按新版标准兼容', {exact:true}).waitFor()
  assert.equal(await editor.inputValue(),legacy)
  console.log('Layout engine switch, lazy ELK, persistence and source override OK')
})
