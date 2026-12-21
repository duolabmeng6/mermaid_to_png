import { studio } from './studio.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

await studio(async ({ page, editor, load, button, exportSvg }) => {
  page.setDefaultTimeout(15000)
  await button('快速示例').click()
  await button('JSON 结构图').click()
  const modal = page.locator('.source-dialog[open]')
  await modal.locator('img').waitFor()
  assert.match(await modal.locator('textarea').inputValue(), /^json\n/)
  await button('回到原稿').click()
  await load('json\n{\n  "a": [{"id": 1},\n    {"id": 2}]\n}')
  await page.locator('.diagram text').filter({hasText:/^2$/}).first().click()
  assert.equal(await editor.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd).trim()), '{"id": 2}]')
  const [svg] = await Promise.all([page.waitForEvent('download'), exportSvg.click()])
  assert.match(await readFile(await svg.path(), 'utf8'), />id<\/text>/)
  await button('导出 PNG').click()
  const link = page.locator('.png-preview-dialog[open] a[download]')
  const [file] = await Promise.all([page.waitForEvent('download'), link.click()])
  assert.equal((await readFile(await file.path())).toString('hex', 0, 8), '89504e470d0a1a0a')
  console.log('JSON gallery, linked source, SVG and PNG OK')
})
