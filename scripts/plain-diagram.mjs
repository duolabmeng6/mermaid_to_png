import { studio } from './studio.mjs'
import assert from 'node:assert/strict'

await studio(async ({ page, button, editor, ready }) => {
  const text = '1. 提交报销\n2. 部门审批\n3. 财务打款'
  await page.getByLabel('文字绘图', { exact: true }).fill(text)
  await button('立即生成 · 本地预览').click()
  await button('使用这张图').click()
  await ready()
  await page.reload()
  await ready()
  assert.equal(await page.getByLabel('文档名称', { exact: true }).inputValue(), '报销流程图')
  await button('版本历史').click()
  assert.equal(await page.getByLabel('历史源码').textContent(), text)
  await page.keyboard.press('Escape')
  await editor.fill('提交退款 → 审核')
  await button('另存副本').click()
  await ready()
  assert.equal(await page.getByLabel('文档名称', { exact: true }).inputValue(), '退款流程图')
})

await studio(async ({ page, button, editor, ready, shot }) => {
  let previousPreview
  for (const text of ['1. 提交报销申请\n2. 部门主管审批\n3. 财务审核\n4. 出纳打款', '提交申请 --> 主管审批 --> 财务打款', '周末计划\n  周六\n    爬山\n  周日\n    买菜']) {
    await editor.fill(text)
    if (previousPreview) {
      await page.waitForFunction(src => window.released.has(src), previousPreview)
      previousPreview = undefined
    }
    await page.getByAltText('文字转换预览').evaluate(img => img.decode())
    assert.equal(await page.locator('.error-card,.preview-error,.is-error').count(), 0)
    assert.equal(await editor.inputValue(), text)
    await button('使用这张图').click()
    await ready()
    assert.match(await editor.inputValue(), /flowchart|mindmap/)
    await button('版本历史').click()
    assert.equal(await page.getByLabel('历史源码').textContent(), text)
    await button('对比图形').click()
    for (const name of ['当前源码预览', '历史源码预览'])
      await page.getByAltText(name, { exact: true }).evaluate(img => img.decode())
    await page.getByText('文字预览 · 恢复后仍为原文', { exact: false }).waitFor()
    if (text.startsWith('1.')) {
      await shot('text-history')
      await button('恢复此版本…').click()
      await button('确认恢复').click()
      await button('管理文档').click()
      const thumbnail = page.locator('.doc-info .thumbnail')
      const url = await thumbnail.locator('img').evaluate(async img => {
        await img.decode()
        window.released = new Set()
        const revoke = URL.revokeObjectURL
        URL.revokeObjectURL = src => { window.released.add(src); revoke(src) }
        return img.src
      })
      await thumbnail.click()
      const picture = page.getByRole('region', { name: '文档图表预览' }).locator('img')
      assert.equal(await picture.evaluate(async img => { await img.decode(); return img.src }), url)
      await shot('text-document')
      await page.getByRole('group', { name: '查看内容' }).getByRole('button', { name: '源码' }).click()
      assert.equal(await page.getByLabel('文档源码').textContent(), text)
      await page.keyboard.press('Escape')
      await picture.waitFor({ state: 'detached' })
      assert.ok(await thumbnail.locator('img').evaluate(img => img.naturalWidth && !window.released.has(img.src)))
      await page.keyboard.press('Escape')
      await thumbnail.waitFor({ state: 'detached' })
      // The inline conversion stays mounted until we move on to the next text.
      assert.equal(await page.getByAltText('文字转换预览').evaluate(img => img.src), url)
      previousPreview = url
    } else {
      await page.keyboard.press('Escape')
      await button('撤销上一步操作').click()
    }
    assert.equal(await editor.inputValue(), text)
  }
  await button('另存副本').click()
  await ready()
  await button('管理文档').click()
  assert.equal(await page.locator('.doc-info').count(), 2)
})

// After opening a custom flowchart the drawing engine is already local.
// Losing the network must not strand plain text behind a second panel import.
await studio(async ({ page, editor, button, load, ready }) => {
  await load('flowchart LR\nA[收齐发票] --> B[归档]')
  const text = '1. 提交发票\n2. 部门复核\n3. 出纳转账'
  await page.context().setOffline(true)
  await editor.fill(text)
  const image = page.locator('.text-preview img')
  await image.evaluate(el => el.decode())
  await button('使用这张图').click()
  await ready()
  assert.match(await page.locator('.diagram').innerText(), /部门复核/)
  await editor.press('Control+z')
  await image.evaluate(el => el.decode())
  assert.equal(await editor.inputValue(), text)
  console.log('Local text drawing and undo work after the editor goes offline')
})
