import { saveSample } from './save-sample.mjs'
import assert from 'node:assert/strict'
import { studio } from './studio.mjs'

const broken = 'flowchart LR\nA[申请] --> B{缺括号'
const markdown = ['# 需求图', '~~~mermaid', 'flowchart LR', 'X[评估] --> Y', '~~~',
  '# 审核图', '~~~mermaid', broken, '~~~', '# 脑图', '~~~mermaid', 'mindmap', '  结算', '    完成', '~~~'].join('\n')

await studio(async ({ page, editor, button, ready, shot }) => {
  const select = async name => {
    await button('选择文档').click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  const thumbnail = index => page.locator('.thumbnail-card').nth(index).click()
  await saveSample(page)
  await page.locator('.save-status').filter({ hasText: '已保存到本地' }).waitFor()
  await page.evaluate(({ broken, markdown }) => {
    const key = 'mermaid-image-studio:documents:v1'
    const library = JSON.parse(localStorage.getItem(key))
    const doc = library.documents[0]
    library.documents.push({ ...doc, id: 'broken', title: '申请图', code: broken },
      { ...doc, id: 'many', title: '多图稿', code: markdown })
    localStorage.setItem(key, JSON.stringify(library))
  }, { broken, markdown })
  await page.reload()
  await ready()
  const empty = page.locator('.preview-error')
  const isolated = async label => {
    await empty.waitFor()
    assert.ok((await empty.innerText()).includes(label))
    assert.equal(await page.locator('.diagram svg').count(), 0)
    assert.ok(await button('导出 SVG').isDisabled())
    assert.ok(await button('导出 PNG').isDisabled())
  }
  await select('申请图')
  await isolated('申请图')
  const report = page.locator('.error-card')
  await report.getByText(/第 2 行附近的花括号/).waitFor()
  await report.getByText('技术详情').click()
  await report.locator('pre').waitFor()
  await button('重试渲染').click()
  await isolated('申请图')
  await shot('broken-doc')
  await select('多图稿')
  await ready()
  await page.locator('.thumbnail-card').nth(1).getByText(/渲染失败/).waitFor()
  await thumbnail(1)
  await isolated('审核图')
  await report.getByText(/第 2 张 · 检查文档第 9 行附近的花括号/).waitFor()
  const selected = () => editor.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))
  assert.equal(await selected(), 'A[申请] --> B{缺括号')
  await shot('error-line')
  await editor.click()
  await editor.press('Control+Home')
  await thumbnail(1)
  assert.equal(await selected(), 'A[申请] --> B{缺括号')
  await thumbnail(2)
  await ready()
  await thumbnail(1)
  await isolated('审核图')
  await button('收起源码面板').click()
  await button('全屏预览').click()
  await button('退出全屏').waitFor()
  await isolated('审核图')
  await shot('broken-block')
  await button('定位源码').click()
  await page.locator('.code-input:focus').waitFor()
  assert.ok(await editor.evaluate(el => el.selectionStart >= el.value.indexOf('# 审核图')))
  await editor.fill(markdown.replace('缺括号', '可以报销吗}'))
  await ready()
  await editor.fill(markdown)
  await page.locator('.stale-preview-notice').waitFor()
  assert.ok((await page.locator('.diagram').innerText()).includes('可以报销吗') ||
    (await page.locator('.diagram').textContent()).includes('可以报销吗'))
  assert.ok(await button('导出 SVG').isDisabled())
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('mermaid-image-studio:documents:v1')).documents
    .some(doc => doc.id === 'many' && doc.recovery?.[0]?.code.includes('可以报销吗')))
  await thumbnail(0)
  await ready()
  await thumbnail(1)
  const checkRecovery = async () => {
    await page.locator('.stale-preview-notice').waitFor()
    assert.match(await page.locator('.diagram').textContent(), /可以报销吗/)
    assert.equal(await editor.inputValue(), markdown)
    assert.ok(await button('导出 SVG').isDisabled())
    assert.ok(await button('导出 PNG').isDisabled())
  }
  await checkRecovery()
  await page.reload()
  await thumbnail(1)
  await checkRecovery()
  await button('查看上次可用版').click()
  await button('恢复这张图').click()
  await ready()
  assert.equal(await editor.inputValue(), markdown.replace('缺括号', '可以报销吗}'))
  await editor.press('Control+z')
  await report.waitFor()
  assert.equal(await editor.inputValue(), markdown)
  console.log('Diagnostic lines, thumbnail navigation, retry, local recovery and undo OK')
  console.log('Render isolation across documents and blocks, full screen, source navigation and same-block fallback OK')
})
