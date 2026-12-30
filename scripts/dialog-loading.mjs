import assert from 'node:assert/strict'
import { studio } from './studio.mjs'

await studio(async ({ page, button, editor, shot }) => {
  const source = await editor.inputValue()
  const { promise: hold, resolve: resume } = Promise.withResolvers()
  const chunk = /\/TableImport(?:-[\w-]+\.js|\.vue)(?:\?.*)?$/
  await page.route(chunk, async route => {
    await hold
    await route.continue()
  })
  await Promise.all([page.waitForRequest(chunk), button('表格转流程图').click()])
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
