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
  await page.reload({ waitUntil: 'domcontentloaded' })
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

{
  const requests = []
  await studio(async ({ page, button }) => {
    const ai = button('AI 助手')
    for (const tool of [button('快速示例'), button('流程演练'), ai]) {
      await tool.hover()
      await tool.focus()
    }
    await page.waitForLoadState('networkidle')
    assert.deepEqual(requests, [])
    await button('流程演练').click()
    await page.getByRole('dialog', { name: '流程演练', exact: true }).waitFor()
    assert.ok(requests.includes('FlowRun'))
    await page.keyboard.press('Escape')
    await ai.click()
    await page.locator('#ai-chat').waitFor()
    assert.equal(requests.filter(name => name === 'AiChat').length, 1)
    console.log('Data saver · idle, hover and focus stay local, rehearsal and chat open on demand')
  }, async page => {
    // Install before navigation. A previous page could still start its own
    // idle preloads between adding the request listener and reloading.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } })
    })
    page.on('request', request => {
      const url = new URL(request.url())
      const match = url.pathname.match(/\/(DeliveryDialog|FlowRun|TableImport|ExampleGallery|AiChat)(?:-[\w-]+\.js|\.vue)$/)
      if (match) requests.push(url.searchParams.get('type') === 'style' ? match[1] + '.css' : match[1])
    })
  })
}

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
    // Firefox includes dynamically requested styles in the window load
    // event. Wait for the editable UI while the stylesheet is held back.
    await page.reload({ waitUntil: 'domcontentloaded' })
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

// Loading a cancelled editor must never steal focus from the next task.
await studio(async ({ page, editor }) => {
  const { promise: hold, resolve: resume } = Promise.withResolvers()
  const source = await editor.inputValue()
  await page.route(/\/EdgeLabelDialog(?:-[\w-]+\.js|\.vue)(?:\?.*)?$/, async route => {
    await hold
    await route.continue()
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  const edge = page.locator('.diagram g.is-edge-label-editable').first()
  await edge.press('Enter')
  const pending = page.locator('dialog[open].opening')
  try {
    await pending.waitFor()
    await page.keyboard.press('Escape')
    await pending.waitFor({ state: 'detached' })
    await editor.focus()
  } finally { resume() }
  await page.waitForLoadState('networkidle')
  assert.equal(await page.locator('.edge-inline-editor').count(), 0)
  assert.ok(await editor.evaluate(el => el === document.activeElement))
  await edge.press('Enter')
  const label = page.getByLabel('连接线文字', { exact: true })
  await label.waitFor()
  await label.press('Escape')
  assert.equal(await editor.inputValue(), source)
})

// Only the remote panel fails. Stay in the same document manager and try
// again with the keyboard once the connection comes back.
await studio(async ({ page, button, editor, shot }) => {
  const before = await editor.inputValue()
  const chunk = /\/WebDavPanel(?:-[\w-]+\.js|\.vue)(?:\?.*)?$/
  await page.route(chunk, route => route.abort())
  await button('管理文档').click()
  const tab = button('远端 WebDAV')
  await tab.press('Enter')
  const failed = page.getByRole('alert').filter({ hasText: '远端文档面板加载失败' })
  await failed.waitFor()
  await shot('retry-remote')
  await page.unroute(chunk)
  await failed.getByRole('button', { name: '重试' }).press('Enter')
  await button('连接 WebDAV').waitFor()
  assert.ok(await tab.evaluate(el => document.activeElement === el))
  await page.keyboard.press('Escape')
  assert.equal(await editor.inputValue(), before)
  console.log('WebDAV panel · keyboard retry in place after failed module load OK')
})
