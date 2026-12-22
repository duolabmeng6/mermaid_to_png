import { studio } from './studio.mjs'
import assert from 'node:assert/strict'

await studio(async ({ page, button, editor, ready }) => {
  for (const text of ['提交申请 --> 主管审批 --> 财务打款', '周末计划\n  周六\n    爬山\n  周日\n    买菜']) {
    await editor.fill(text)
    await page.getByAltText('文字转换预览').evaluate(img => img.decode())
    assert.equal(await page.locator('.error-card,.preview-error,.is-error').count(), 0)
    assert.equal(await editor.inputValue(), text)
    await button('使用这张图').click()
    await ready()
    assert.match(await editor.inputValue(), /flowchart|mindmap/)
    await button('版本历史').click()
    assert.equal(await page.getByLabel('历史源码').textContent(), text)
    await page.keyboard.press('Escape')
    await button('撤销上一步操作').click()
    assert.equal(await editor.inputValue(), text)
  }
  await button('另存副本').click()
  await ready()
  await button('管理文档').click()
  assert.equal(await page.locator('.doc-info').count(), 2)
})
