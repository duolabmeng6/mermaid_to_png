import { downloadBytes } from './studio.mjs'
import { pick, choices } from './picker.mjs'
import { launch, openStudio } from './launch.mjs'
import { saveSample } from './save-sample.mjs'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'

const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const escape = () => page.keyboard.press('Escape')
  const inspect = async (name) => {
    console.log(name)
    if (process.env.SHOTS)
      await page.screenshot({ path: process.env.SHOTS + '/' + name + '.jpg', fullPage: true })
  }
  const nodes = page.locator('.is-node-editable')
  const editor = page.locator('textarea:visible').first()
  const ready = async () => {
    await page.locator('.render-status.is-valid').waitFor()
    await button('导出 SVG').click({ trial: true })
  }
  await openStudio(page)
  await nodes.first().waitFor()
  await inspect('home')
  // The duplicate-import prompt is only shown for documents the user kept.
  await saveSample(page)
  const repo = page.getByRole('link', { name: '打开 GitHub 仓库' })
  await repo.click({ trial: true })
  assert.equal(await repo.getAttribute('href'), 'https://github.com/duolabmeng6/mermaid_to_png')
  await click('快捷键')
  await inspect('shortcuts')
  await click('快捷键')
  await click('管理文档')
  await inspect('documents')
  const row = page.locator('tr[aria-current=true]')
  await row.getByRole('button', { name: '更多操作', exact: true }).click()
  const doc = await downloadBytes(row.getByRole('button', { name: '导出', exact: true }))
  await escape()
  await page
    .locator('.document-bar input[type=file]')
    .setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: doc })
  await click('另存副本')
  await click('选择文档')
  await page.locator('.document-picker [role=option]').nth(1).waitFor()
  await escape()
  await click('图片排版 设置')
  await inspect('settings')
  // The look and the spacing presets share their CSS, not their actions.
  const compact = page.getByRole('group', { name: '排版方案' }).getByRole('button', { name: '紧凑' })
  await compact.click()
  assert.equal(await compact.getAttribute('aria-pressed'), 'true')
  await click('撤销排版')
  assert.equal(await compact.getAttribute('aria-pressed'), 'false')
  await page.locator('.appearance-panel').getByText('重做', { exact: true }).click()
  assert.equal(await compact.getAttribute('aria-pressed'), 'true')
  assert.equal(await button('标准').getAttribute('aria-pressed'), 'true')
  const config = await downloadBytes(button('导出配置'))
  await page
    .locator('.appearance-panel input[type=file]')
    .setInputFiles({ name: 'config.json', mimeType: 'application/json', buffer: config })
  await ready()
  await click('图片排版 收起')
  for (const item of ['备注与链接', '设置节点外观', '查看节点信息', '删除节点']) {
    await nodes.first().click({ button: 'right' })
    await page.getByRole('menuitem').filter({ hasText: item }).first().click()
    await page.locator('dialog[open]').waitFor()
    await inspect(item)
    await escape()
  }
  const menu = async (label) => {
    await nodes.first().click({ button: 'right' })
    await page.getByRole('menuitem').filter({ hasText: label }).first().click()
  }
  await menu('备注与链接')
  const dialog = page.locator('dialog[open]')
  await dialog.locator('textarea').fill('文档验收')
  const url = dialog.getByLabel('资料链接')
  const link = dialog.getByRole('link', { name: '在新标签页打开链接' })
  const beforeLink = await url.boundingBox()
  await url.fill('https://example.org/guide')
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer')
  assert.equal(await link.getAttribute('target'), '_blank')
  assert.ok((await link.boundingBox()).height >= 32)
  assert.deepEqual(await url.boundingBox(), beforeLink)
  await url.press('Tab')
  assert.ok(await link.evaluate(el => el === document.activeElement))
  await url.fill('')
  assert.equal(await link.count(), 0)
  assert.deepEqual(await url.boundingBox(), beforeLink)
  await url.fill('https://example.org/guide')
  await click('保存备注')
  await ready()
  await menu('备注与链接')
  assert.equal(await dialog.locator('textarea').inputValue(), '文档验收')
  await escape()
  await menu('设置节点外观')
  const fill = dialog.getByLabel('填充色', { exact: true })
  await fill.fill('#123abc')
  assert.equal(await dialog.getByLabel('填充色 HEX').inputValue(), '#123ABC')
  await dialog.locator('input[type=number]').last().fill('23')
  await click('应用外观')
  await ready()
  assert.match(await editor.inputValue(), /font-size:23px/)
  assert.match(await editor.inputValue(), /fill:#123abc/)
  await menu('设置节点外观')
  await dialog.getByRole('button', { name: '恢复默认' }).click()
  await ready()
  assert.doesNotMatch(await editor.inputValue(), /font-size:23px/)
  await page.locator('.is-edge-label-editable:visible').first().dblclick()
  await inspect('edge')
  await page.getByLabel('连接线文字', { exact: true }).fill('确认')
  await page.keyboard.press('Enter')
  await ready()
  assert.ok((await editor.inputValue()).includes('确认'))
  await page.locator('[title="撤销（Cmd/Ctrl+Z）"]').click()
  await ready()
  assert.ok(!(await editor.inputValue()).includes('确认'))
  await nodes.first().click()
  await nodes.nth(1).click({ modifiers: ['Shift'] })
  await click('节点操作（2）')
  await inspect('multi-select')
  await escape()
  for (const mode of ['连接模式', '排序模式']) {
    const toggle = page.locator('button').filter({ hasText: mode }).first()
    await toggle.click()
    await inspect(mode)
    if (mode === '连接模式') {
      const before = await editor.inputValue()
      for (const offset of [16, 32, 48]) {
        const rect = await nodes.first().boundingBox()
        const x = rect.x + rect.width / 2,
          y = rect.y + rect.height / 2
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x + offset, y + offset, { steps: 4 })
        await page.locator('.edge-drag-overlay').waitFor()
        assert.equal(await page.locator('.empty-state').count(), 0)
        await page.keyboard.press('Escape')
        await page.mouse.up()
        assert.equal(await editor.inputValue(), before)
      }
    }
    await toggle.click()
  }
  await click('全屏预览')
  await inspect('fullscreen')
  const hiddenHeader = page.locator('.is-fullscreen-header-hidden')
  await page.mouse.move(600, 400)
  await hiddenHeader.waitFor({ timeout: 7500 })
  await page.mouse.move(600, 2)
  await hiddenHeader.waitFor({ state: 'detached' })
  await click('退出全屏')
  for (const example of ['时序图', '类图', '甘特图', '流程图']) {
    await click(example)
    await page.locator('.source-dialog img').waitFor()
    await click('另存为本地文档')
    await page.locator('.source-dialog').waitFor({ state: 'hidden' })
    await ready()
    const flow = example === '流程图'
    assert.equal(await page.getByLabel('流程图排版', { exact: true }).count(), Number(flow))
    assert.equal(await button('连接模式').count(), Number(flow))
    assert.equal(await button('排序模式').count(), Number(flow))
    for (const name of ['图表主题', '图片背景', '预览缩放'])
      assert.ok(await page.getByLabel(name, { exact: true }).isEnabled())
    await inspect(example)
  }
  assert.match((await downloadBytes(button('导出 SVG'))).toString(), /<svg/)
  await click('导出 PNG')
  await page.locator('dialog[open] img').waitFor()
  await inspect('png')
  await click('查看原始像素')
  const png = await downloadBytes(page.locator('dialog[open] a[download]'))
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a')
  await escape()
  // Isolate clipboard writes from the desktop. Compare the clipboard payload
  // with the exact bytes offered for download and decode the corner pixel.
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async write([item]) {
          window.copiedPng = await item.getType('image/png')
        },
      },
    }),
  )
  for (const background of ['transparent', 'white']) {
    await pick(page.getByLabel('图片背景', { exact: true }), background)
    await click('导出 PNG')
    await pick(dialog.getByLabel('PNG 清晰度', { exact: true }), '1')
    await pick(dialog.getByLabel('PNG 四周留白', { exact: true }), '16')
    assert.equal(await dialog.locator('.png-preview-image.is-transparent').count(), Number(background === 'transparent'))
    await click('复制图片')
    await dialog.locator('.copy-message').filter({ hasText: '图片已复制' }).waitFor()
    const corner = await dialog.locator('img').evaluate(async (img) => {
      const image = await createImageBitmap(window.copiedPng)
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.drawImage(image, 0, 0)
      image.close()
      const payload = new Uint8Array(await window.copiedPng.arrayBuffer())
      const download = await (
        await fetch(img.closest('dialog').querySelector('a[download]').href)
      ).arrayBuffer()
      if (
        payload.byteLength !== download.byteLength ||
        !new Uint8Array(download).every((b, i) => b === payload[i])
      )
        throw Error('PNG mismatch')
      return [...ctx.getImageData(0, 0, 1, 1).data]
    })
    assert.deepEqual(corner, background === 'white' ? [255, 255, 255, 255] : [0, 0, 0, 0])
    await escape()
  }
  for (const field of ['图表主题', '流程图排版', '图片背景', '预览缩放']) {
    const select = page.getByLabel(field, { exact: true })
    const initial = await select.getAttribute('value')
    for (const value of await choices(select)) {
      const previous = await select.getAttribute('value')
      await pick(select, value)
      await ready()
      if (field === '预览缩放' && value === 'lock') {
        // Lock is a command; it must keep the chosen numerical scale.
        await page.getByText('已锁定', { exact: true }).waitFor()
        assert.equal(await select.getAttribute('value'), previous)
      } else assert.equal(await select.getAttribute('value'), value)
      if (field === '图表主题') {
        const label = page.locator('.diagram .edgeLabel rect.background, .diagram .edgeLabel[data-id] > rect').first()
        const alpha = await label.evaluate(rect => {
          const style = getComputedStyle(rect)
          const ctx = document.createElement('canvas').getContext('2d')
          ctx.fillStyle = style.fill
          ctx.globalAlpha = Number(style.opacity) * Number(style.fillOpacity)
          ctx.fillRect(0, 0, 1, 1)
          return ctx.getImageData(0, 0, 1, 1).data[3]
        })
        assert.equal(alpha, 255, value + ' must mask the line behind the label')
      }
    }
    await pick(select, initial)
    await ready()
  }
  await click('清空')
  await click('确认清空')
  await page.locator('.empty-state').waitFor()
  // A keystroke in ordinary steps must not remount the diagram editor,
  // drop the previous image during debounce or apply an outdated conversion.
  await editor.fill('提交申请 → 主管审批 → 财务打款')
  const live = page.getByAltText('文字转换预览')
  const oldImage = await live.elementHandle()
  await oldImage.evaluate(img => img.decode())
  await editor.press('End')
  await editor.pressSequentially('2027')
  await page.locator('.text-preview .use:enabled').waitFor()
  assert.ok(await oldImage.evaluate(async img => {
    if (!img.isConnected) return false
    await img.decode()
    return (await (await fetch(img.src)).text()).includes('财务打款2027')
  }))
  await click('使用这张图')
  await ready()
  assert.match(await editor.inputValue(), /财务打款2027/)
  await editor.fill('flowchart LR\n A[')
  await page.locator('.render-status.is-error').waitFor()
  const repairs = page.locator('.error-card')
  assert.ok(await repairs.locator('button, summary').evaluateAll(els => els.length >= 3 &&
    els.every(el => el.offsetHeight >= 24 && el.scrollWidth <= el.clientWidth)))
  await repairs.getByRole('button', { name: '前往第 2 行' }).click()
  assert.ok(await editor.evaluate(el => el === document.activeElement && el.selectionStart === el.value.indexOf(' A[')))
  await page.locator('[title="恢复默认示例"]').click()
  await click('替换原稿…')
  await click('确认替换')
  await page.locator('.source-dialog').waitFor({ state: 'hidden' })
  await ready()
  assert.equal(await button('新建脑图').count(), 0)
  await click('新建文档')
  await page.locator('fieldset label').filter({ hasText: '脑图' }).click()
  await click('创建并打开')
  await page.locator('.mindmap-node').first().waitFor()
  await click('脑图大纲')
  await inspect('outline')
  for (const layout of ['tree', 'radial', 'source']) {
    await pick(page.getByLabel('脑图布局', { exact: true }), layout)
    await ready()
    const centered = page.locator('.diagram .mindmap-node > .label[transform^="translate(0,"] text, .diagram .mindmap-node > text.mindmap-node-label')
    assert.ok(await centered.count())
    assert.equal(await centered.first().evaluate((el) => getComputedStyle(el).textAnchor), 'middle')
  }
  const search = page.getByLabel('查找节点')
  await search.fill('分支')
  await search.press('Enter')
  assert.ok(await search.evaluate((el) => el === document.activeElement))
  await search.clear()
  for (const item of ['新增子节点', '新增同级节点', '移动到其他父节点']) {
    await nodes.nth(1).click({ button: 'right' })
    await page.getByRole('menuitem').filter({ hasText: item }).click()
    await page.locator('dialog[open]').waitFor()
    if (item.startsWith('新增')) {
      const description = await page.locator('.node-edit-form p').innerText()
      assert.match(description, /分支/)
      assert.doesNotMatch(description, /node_\d+/)
    }
    await inspect(item)
    await escape()
  }
  // Deep outlines must not squeeze a label down to a vertical strip or move the canvas on collapse.
  const subject = '第一季度财务审核及转账'
  const labels = [...Array.from({ length: 14 }, (_, i) => '部门' + i), subject, '打款']
  const deep = 'mindmap\n' + labels.map((name, i) => '  '.repeat(i + 1) + name).join('\n')
  await editor.fill(deep)
  await ready()
  const outline = page.locator('.mindmap-outline')
  if (!(await outline.isVisible())) await click('脑图大纲')
  const deepRow = page.getByRole('treeitem', { name: subject, exact: true })
  await deepRow.waitFor()
  const outlineWidth = await outline.evaluate(el => el.clientWidth)
  assert.ok(await outline.locator('button').evaluateAll(list => list.length > 1 &&
    list.every(el => Math.min(el.offsetWidth, el.offsetHeight) >= 24)))
  await click('折叠 ' + subject)
  await button('展开 ' + subject).waitFor()
  await ready()
  assert.equal(await outline.evaluate(el => el.clientWidth), outlineWidth)
  assert.ok(await deepRow.evaluate(el => el.offsetHeight <= 90 && el.scrollWidth <= el.clientWidth))
  assert.equal(await editor.inputValue(), deep)
  await inspect('outline-deep')
  await click('展开 ' + subject)
  await ready()
  await editor.fill(
    '# 甲\n~~~mermaid\nflowchart LR\n A --> B\n~~~\n# 乙\n~~~mermaid\nmindmap\n  root((中心))\n    分支\n~~~',
  )
  await page.locator('.thumbnail-svg').nth(1).waitFor()
  const desktop = async (width, height) => {
    await page.setViewportSize({ width, height })
    await ready()
    await page.evaluate(() => document.fonts.ready)
    await page
      .locator('.thumbnail-svg')
      .evaluateAll((images) => Promise.all(images.map((img) => img.decode())))
    const clipped = await page.evaluate(() => {
      const failures = []
      const name = document.querySelector('.export-actions .svg-name')
      const target = name.getBoundingClientRect()
      if (target.width < 28 || name.previousElementSibling.getBoundingClientRect().right > target.left)
        failures.push('SVG download and filename buttons')
      for (const element of document.querySelectorAll(
        'html, .app-header, .panel-title-wrap, .panel-header, .example-list, .settings-bar, .export-actions, .document-bar, .thumbnail-list, .appearance-panel',
      )) {
        if (element.scrollWidth > element.clientWidth + 1) failures.push(element.className || 'html')
      }
      for (const element of document.querySelectorAll(
        '.panel-title, .example-button, .export-actions button',
      )) {
        const text = new Range()
        text.selectNodeContents(element)
        const lines = [...text.getClientRects()].filter((rect) => rect.width > 0)
        if (lines.some((rect) => Math.abs(rect.y - lines[0].y) > 8)) failures.push(element.textContent)
        const rect = element.getBoundingClientRect()
        if (rect.x < 0 || rect.right > innerWidth || rect.bottom > innerHeight)
          failures.push(element.textContent)
      }
      for (const element of document.querySelectorAll('.thumbnail-svg')) {
        const box = element.getBoundingClientRect()
        const view = element.closest('.thumbnail-preview').getBoundingClientRect()
        if (
          !element.naturalWidth ||
          getComputedStyle(element).objectFit !== 'contain' ||
          box.left < view.left ||
          box.top < view.top ||
          box.right > view.right ||
          box.bottom > view.bottom
        )
          failures.push('thumbnail')
      }
      return failures
    })
    assert.deepEqual(clipped, [], width + 'px: ' + clipped)
    assert.match(await page.locator('.example-label').innerText(), /快速示例/, width + 'px: gallery label')
    assert.equal(await page.locator('.example-button:visible').count(), 4)
  }
  const sizes = [
    [1280, 720],
    [1440, 900],
    [1920, 1080],
  ]
  // Check the transitions from compact to labelled actions with ZIP visible.
  for (const width of [1472, 1576, 1840, 1928, 2080]) await desktop(width, 900)
  for (const [width, height] of sizes) {
    await desktop(width, height)
    assert.equal(await page.locator('.export-actions button:not(.rehearse):visible').count(), 8)
    assert.equal(await page.locator('.export-actions .rehearse:visible').count(), 1)
    assert.ok(await button('流程演练').isVisible())
    assert.ok(await page.locator('.preview-header').getByRole('button', {name: '完成绘图'}).isVisible())
    assert.ok(await button('修改导出文件名').isVisible())
    await inspect('flow' + width)
    await click('导出 PNG')
    await page.locator('dialog[open] img').waitFor()
    for (const select of await page.locator('dialog[open] [role=combobox]').all()) {
      const rect = await select.boundingBox()
      assert.ok(rect.width >= 110 && rect.x + rect.width <= width && rect.y + rect.height <= height)
    }
    const preview = await dialog.locator('.png-preview-image').boundingBox()
    const settings = await dialog.locator('.png-preview-actions').boundingBox()
    const copy = await button('复制图片').boundingBox()
    const save = await dialog.locator('a[download]').boundingBox()
    assert.ok(preview.x + preview.width <= settings.x && settings.x + settings.width <= width)
    assert.ok(Math.abs(copy.width - save.width) < 1 && save.y + save.height <= height)
    // Changing the disclosure must not push either action below a scroll fold.
    const editable = dialog.getByLabel('包含可编辑源码')
    await editable.check()
    const download = await button('下载可编辑 PNG').boundingBox()
    const border = await dialog.boundingBox()
    assert.ok(download.y + download.height <= border.y + border.height && download.x + download.width <= border.x + border.width)
    assert.deepEqual(download, save)
    assert.deepEqual(await button('复制图片').boundingBox(), copy)
    await editable.uncheck()
    await inspect('png' + width)
    await escape()
  }
  await page.locator('.thumbnail-card').nth(1).click()
  await nodes.first().waitFor()
  await ready()
  if (await button('脑图大纲').isVisible()) await click('脑图大纲')
  await click('图片排版 设置')
  for (const [width, height] of sizes.toReversed()) {
    await desktop(width, height)
    const rect = await page.locator('.preview-stage').boundingBox()
    assert.ok(rect.width >= 480 && rect.height >= 290)
    await inspect('multi' + width)
  }
  await click('图片排版 收起')
  const entries = unzipSync(await downloadBytes(button('全部 ZIP')))
  assert.deepEqual(Object.keys(entries), ['01-甲.png', '02-乙.png'])
  for (const bytes of Object.values(entries))
    assert.equal(Buffer.from(bytes).toString('hex', 0, 8), '89504e470d0a1a0a')
  await editor.fill(
    '# 正常\n~~~mermaid\nflowchart LR\n A --> B\n~~~\n# 错图\n~~~mermaid\nflowchart TD\n A[\n~~~',
  )
  await page.locator('.thumbnail-card').first().click()
  await ready()
  const partial = unzipSync(await downloadBytes(button('全部 ZIP')))
  assert.deepEqual(Object.keys(partial), ['01-正常.png', '导出失败.txt'])
  assert.match(new TextDecoder().decode(partial['导出失败.txt']), /2\. 错图/)
  assert.deepEqual(errors, [])
  console.log('OK')
} finally {
  await browser.close()
}
