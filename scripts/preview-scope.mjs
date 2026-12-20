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
  await shot('broken-doc')
  await select('多图稿')
  await ready()
  await thumbnail(1)
  await isolated('审核图')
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
  await thumbnail(0)
  await ready()
  await thumbnail(1)
  await isolated('审核图')
  console.log('Render isolation across documents and blocks, full screen, source navigation and same-block fallback OK')
})
