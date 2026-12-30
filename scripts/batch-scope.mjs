import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { studio, reloadSaved } from './studio.mjs'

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

  // Prepending a chart changes both the selected index and the index of
  // the hidden budget. Check the actual file, not just the dialog counts.
  const intro = '# 总览\n~~~mermaid\nflowchart LR\nC[核对] --> D[提交]\n~~~\n'
  const moved = async () => {
    await page.locator('.thumbnail-card').nth(2).waitFor()
    await ready()
    await button('全部 ZIP').click()
    const row = prompt.locator('li').nth(1)
    await row.getByRole('radio', { checked: true, name: /当前视图 8 个节点/ }).waitFor()
    assert.match(await row.innerText(), /招聘总览/)
    await shot('moved-budget')
    const files = unzipSync(await download(prompt.getByRole('button', { name: '下载 ZIP' })))
    assert.deepEqual(Object.keys(files), ['01-总览.png', '02-招聘总览.png', '03-入职流程.png'])
    assert.ok(visible.equals(files['02-招聘总览.png']))
  }
  await editor.press('Control+Home')
  await page.keyboard.insertText(intro)
  assert.equal(await editor.inputValue(), intro + md)
  await moved()
  await page.locator('.thumbnail-card').nth(1).click()
  await ready()
  assert.equal(await nodes.count(), 8)
  await editor.press('Control+z')
  await ready()
  assert.equal(await editor.inputValue(), md)
  assert.equal(await nodes.count(), 8)
  await editor.press('Control+Shift+z')
  await moved()
  await editor.press('Control+z')
  await ready()
  await zip(8, visible)
  console.log('Moved chart · folded ZIP bytes follow the new position, undo and redo OK')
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
  await reloadSaved(page, await editor.inputValue())
  await scope.waitFor()
  await ready()
  await zip(10, full)
  console.log('Batch scope · verified original PNG bytes for local, inactive, shared and reloaded folds')
})

await studio(async ({ page, editor, button, ready, shot }) => {
  const source = ['受理', '处理', '回访'].map((title, i) =>
    '# ' + title + '\n~~~~mermaid\nflowchart LR\nA[步骤 ' + (i + 1) + '] --> B[确认]\n~~~~').join('\n\n')
  const original = source.slice(0, -4)
  const download = async target => {
    const [file] = await Promise.all([page.waitForEvent('download'), target.click()])
    const zip = unzipSync(await readFile(await file.path()))
    for (const bytes of Object.values(zip)) {
      assert.equal(Buffer.from(bytes.slice(1, 4)).toString(), 'PNG')
      assert.ok(await page.evaluate(async bytes => {
        const image = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }))
        return image.width > 0 && image.height > 0
      }, Array.from(bytes)))
    }
    return Object.keys(zip)
  }
  // Check the first visible count, even if the diagram finishes before Playwright reads it.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('.fence-warning')) return
      window.firstFenceStatus = document.querySelector('.render-status').textContent
      observer.disconnect()
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })
  await editor.fill(original)
  const warning = page.locator('.fence-warning')
  await warning.getByText(/第 14 行/).waitFor()
  assert.match(await page.evaluate(() => window.firstFenceStatus), /2 张/)
  assert.match(await page.locator('.render-status').innerText(), /2 张/)
  await shot('fence-incomplete')
  const zip = button('全部 ZIP')
  await zip.click()
  const prompt = page.locator('.batch-scope[open]')
  await prompt.getByText(/第 14 行/).waitFor()
  await shot('fence-zip')
  await page.keyboard.press('Escape')
  await prompt.waitFor({ state: 'hidden' })
  assert.ok(await zip.evaluate(el => el === document.activeElement))
  await page.keyboard.press('Enter')
  await prompt.getByRole('button', { name: '返回检查' }).click()
  await page.locator('.code-input:focus').waitFor()
  assert.equal(await editor.evaluate(el => el.value.substring(el.selectionStart, el.selectionEnd)), '~~~~mermaid')
  await zip.click()
  assert.deepEqual(await download(button('仅导出这 2 张')), ['01-受理.png', '02-处理.png'])
  await button('补齐结束标记').click()
  await ready()
  assert.equal(await editor.inputValue(), source)
  assert.equal(await warning.count(), 0)
  assert.equal(await page.locator('.render-status').innerText(), '已识别 3 张')
  await button('撤销上一步操作').click()
  await warning.waitFor()
  assert.equal(await editor.inputValue(), original)
  await button('重做上一步操作').click()
  await ready()
  assert.deepEqual(await download(zip), ['01-受理.png', '02-处理.png', '03-回访.png'])
  await editor.fill('~~~mermaid\nflowchart TD\nA --> B')
  await warning.getByText(/第 1 行/).waitFor()
  await button('补齐结束标记').click()
  await ready()
  assert.equal(await editor.inputValue(), '~~~mermaid\nflowchart TD\nA --> B\n~~~')
  console.log('Unclosed Mermaid fences · locate, explicit partial download, repair, undo/redo and PNG decoding OK')
})
