import assert from 'node:assert/strict'
import { studio } from './studio.mjs'

// A first keystroke and the review verdict must not race optional tooling.
await studio(async ({ page, node, button, shot }) => {
  const { promise, resolve } = Promise.withResolvers()
  await page.route(/\/(FlowPaths|NodeQuickBar)(?:-[\w-]+\.js|\.vue)(?:\?.*)?$/, async route => {
    await promise
    await route.continue()
  })
  try {
    await node('A').click()
    await node('A').press('Alt+F10')
    assert.equal(await page.locator('.node-quick button:focus').count(), 1)
    await button('完成绘图').click()
    const dialog = page.getByRole('dialog', { name: '绘图检查' })
    await dialog.getByText('未发现明显的结构问题').waitFor()
    assert.equal(await dialog.locator('.route').count(), 2)
    await shot('immediate-branches')
  } finally { resolve() }
})

await studio(async ({ page, button, editor, shot }) => {
  const source = await editor.inputValue()
  const { promise: hold, resolve: resume } = Promise.withResolvers()
  const chunk = /\/TableImport(?:-[\w-]+\.js|\.vue)(?:\?.*)?$/
  await page.route(chunk, async route => {
    await hold
    await route.continue()
  })
  // Install the slow route before the browser gets a chance to warm the tool.
  await page.reload()
  await button('表格转流程图').click()
  const pending = page.locator('dialog[open].opening')
  try {
    await pending.waitFor({ timeout: 1500 })
    await pending.getByText('正在打开…').waitFor()
    await pending.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
    await shot('dialog-loading')
    await page.keyboard.press('Escape')
    await pending.waitFor({ state: 'detached' })
    await button('管理文档').click()
  } finally { resume() }
  await page.waitForLoadState('networkidle')
  assert.equal(await page.locator('dialog[open]').count(), 1)
  assert.equal(await page.locator('.manager[open]').count(), 1)
  await page.keyboard.press('Escape')
  await button('表格转流程图').click()
  await button('试用报销示例').click()
  await page.locator('dialog[open] .paper svg').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await editor.inputValue(), source)
  // Abort a different first load. Keep the user's document and a way out.
  await page.route(/\/SystemSettings(?:-[\w-]+\.js|\.vue)(?:\?.*)?$/, route => route.abort())
  await button('系统设置').click()
  await pending.getByText(/未能打开/).waitFor()
  await pending.getByRole('button', { name: '关闭' }).click()
  await pending.waitFor({ state: 'detached' })
  assert.equal(await editor.inputValue(), source)
  assert.ok(await button('系统设置').evaluate(el => el === document.activeElement))
  console.log('Delayed tool can be cancelled and reopened without stacking over the document manager')
})

await studio(async ({ page, button }) => {
  const requests = []
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } })
  })
  page.on('request', request => {
    const match = new URL(request.url()).pathname.match(/\/(DeliveryDialog|FlowRun|TableImport|ExampleGallery|AiChat)(?:-[\w-]+\.js|\.vue)$/)
    if (match) requests.push(match[1])
  })
  await page.reload()
  await button('快速示例').hover()
  await page.waitForLoadState('networkidle')
  assert.deepEqual(requests, [])
  await button('流程演练').click()
  await page.getByRole('dialog', { name: '流程演练', exact: true }).waitFor()
  assert.ok(requests.includes('FlowRun'))
  console.log('Data saver · no automatic tool downloads, rehearsal opens on demand')
})

// Production extracts styles. Preload and opening the same tool must wait for
// the same stylesheet, even when script delivery has already completed.
await studio(async ({ page, button }) => {
  if (await page.locator('script[src*="/@vite/client"]').count()) return
  const css = /\/DiagramIntake-[\w-]+\.css$/
  const gate = Promise.withResolvers()
  await page.route(css, async route => {
    await gate.promise
    await route.continue()
  })
  const tool = button('表格转流程图')
  const pending = page.locator('dialog[open].opening')
  const table = page.getByRole('dialog', { name: '表格转流程图' })
  try {
    const requested = page.waitForRequest(css)
    await page.reload()
    await tool.hover()
    await requested
    await tool.click()
    await pending.getByRole('button', { name: '取消' }).waitFor()
    // Withhold the CSS through pointer, focus, click and another render cycle.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.equal(await table.count(), 0)
  } finally { gate.resolve() }
  await table.getByLabel('表格内容').waitFor()
  assert.ok(await table.evaluate(el => el.clientWidth > 900))
  assert.equal(await pending.count(), 0)
  console.log('Table · hover and click share the pending stylesheet in production')
})
