// Run against a production build. Start at the actual input, not Playwright's
// actionability check. Finish on a frame with the expected result decoded.
import assert from 'node:assert/strict'
import { studio } from './studio.mjs'

await studio(async ({ page, button, editor, load, ready }) => {
  const report = {}
  const time = async (name, control, selector, expected = '', input) => {
    await control.evaluate((el, args) => {
      window.done = new Promise((resolve, reject) => {
        el.addEventListener(args.event, () => {
          const start = performance.now()
          function read() {
            const node = document.querySelector(args.selector)
            if (node?.textContent.includes(args.expected) && node.getBoundingClientRect().width &&
                (!(node instanceof HTMLImageElement) || node.complete && node.naturalWidth)) {
              resolve(+(performance.now() - start).toFixed(2))
            } else if (performance.now() - start > 10000) reject(new Error(args.selector))
            else requestAnimationFrame(read)
          }
          requestAnimationFrame(read)
        }, { once: true, capture: true })
      })
    }, { selector, expected, event: input ? 'input' : 'click' })
    if (input) await control.fill(input)
    else await control.click()
    report[name] = await page.evaluate(() => window.done)
  }
  const skip = () => page.keyboard.press('Escape')
  await time('assistant', button('AI 助手'), '#ai-chat textarea')
  await button('收起助手').click()
  await time('tableOpen', button('表格转流程图'), 'dialog[open] textarea[aria-label="表格内容"]')
  await time('tableGraph', button('试用报销示例'), 'dialog[open] .paper > svg')
  await skip()
  await page.getByLabel('文字绘图', { exact: true }).fill('1. 提交申请\n2. 部门审批\n3. 财务打款')
  await time('textPreview', button('立即生成 · 本地预览'), '.text-preview img')
  await time('useText', button('使用这张图'), '.diagram .is-node-editable[data-id="N0"]', '提交申请')
  const source = await editor.inputValue()
  await time('smallEdit', editor, '.diagram .is-node-editable[data-id="N0"]', '提交报销', source.replace('提交申请', '提交报销'))
  await ready()
  await time('runOpen', button('流程演练'), 'dialog[open] .stage g.node[data-mark="current"]', '提交报销')
  await time('runNext', button('下一步'), 'dialog[open] .stage g.node[data-mark="current"]', '部门审批')
  await skip()
  await time('libraryThumb', button('管理文档'), '.doc-info .thumbnail img')
  await time('document', page.locator('.doc-info .thumbnail'), '[aria-label="文档图表预览"] img')
  await skip()
  await skip()
  await time('exampleList', button('快速示例'), 'dialog[open]', 'JSON 结构图')
  await time('example', button('JSON 结构图'), '.source-dialog[open] img')
  await button('回到原稿').click()
  assert.equal(await editor.inputValue(), source.replace('提交申请', '提交报销'))
  await load('flowchart TD\nS[提交报销] --> B{通过吗？}\nB -->|是| C[财务打款]\nB -->|否| D[补充材料] --> S')
  await time('share', button('分享与交付'), 'dialog[open] iframe')
  await time('sop', button('SOP 文档'), 'dialog[open] tbody', '财务打款')
  await time('slide', button('PowerPoint'), '[aria-label="幻灯片预览"]')
  console.log(JSON.stringify(report))
})
