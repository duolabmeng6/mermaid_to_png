import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { studio } from './studio.mjs'

await studio(async ({ page, editor, nodes, node, ready, button, load, shot }) => {
  page.setDefaultTimeout(15000)
  const md = '# 招聘总览\n~~~mermaid\nmindmap\n  root((招聘计划))\n    内部预算\n      研发年薪上限 70 万\n      集团储备名额 15 个\n    招聘节奏\n      春招\n      秋招\n    面试流程\n      技术面\n      HR 面\n~~~\n# 入职流程\n~~~mermaid\nflowchart LR\nA[提交简历] --> B[安排面试]\n~~~'
  await load(md)
  const download = async trigger => {
    const [file] = await Promise.all([page.waitForEvent('download'), trigger.click()])
    return readFile(await file.path())
  }
  const png = async () => {
    await button('导出 PNG').click()
    const dialog = page.locator('.png-preview-dialog[open]')
    const bytes = await download(dialog.locator('a[download]'))
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    return bytes
  }
  const prompt = page.locator('.batch-scope[open]')
  const zip = async (count, expected, change = false) => {
    await button('全部 ZIP').click()
    await prompt.waitFor()
    assert.ok(await prompt.getByRole('radio', { checked: true, name: new RegExp(count + ' 个节点') }).count())
    assert.match(await prompt.innerText(), /入职流程/)
    if (change) await prompt.getByRole('radio', { checked: false }).click()
    await shot('zip-range-' + count + (change ? '-switched' : ''))
    const files = unzipSync(await download(prompt.getByRole('button', { name: '下载 ZIP' })))
    assert.deepEqual(Object.keys(files), ['01-招聘总览.png', '02-入职流程.png'])
    assert.ok(expected.equals(files['01-招聘总览.png']))
  }
  assert.equal(await nodes.count(), 10)
  const full = await png()
  await node('node_1').click({ button: 'right' })
  await page.getByRole('menuitem').filter({ hasText: '折叠下级分支' }).click()
  const scope = page.getByRole('combobox', { name: '脑图导出范围' })
  await scope.click()
  await page.getByRole('option', { name: /当前视图/ }).click()
  await ready()
  const visible = await png()
  assert.ok(!full.equals(visible))
  await zip(8, visible)
  await page.locator('.thumbnail-card').last().click()
  await ready()
  await zip(8, visible)
  await page.locator('.thumbnail-card').first().click()
  await ready()
  assert.equal(await nodes.count(), 8)
  assert.equal(await editor.inputValue(), md)
  await button('保存为共享视图').click()
  await page.getByText('共享视图', { exact: true }).waitFor()
  await scope.click()
  await page.getByRole('option', { name: /完整脑图/ }).click()
  await ready()
  await zip(10, full)
  await zip(10, visible, true)
  await page.reload()
  await scope.waitFor()
  await ready()
  await zip(10, full)
  console.log('Batch scope · verified original PNG bytes for local, inactive, shared and reloaded folds')
})
