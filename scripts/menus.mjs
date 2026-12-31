import { studio } from './studio.mjs'
import * as fc from 'fast-check'
import assert from 'node:assert/strict'

for (const fallback of [false, true])
  await studio(async ({ page, button, load, editor, node, nodes, inline, ready, shot }) => {
    if (fallback) {
      await page.addInitScript(() => {
        delete HTMLElement.prototype.popover
        delete HTMLElement.prototype.focusGroup
      })
      await page.reload()
      await nodes.first().waitFor()
    }
    const menu = page.getByRole('menu')
    const press = (key) => page.keyboard.press(key)
    const closed = () => menu.waitFor({ state: 'detached' })
    const focus = async (locator) =>
      page.waitForFunction((el) => el === document.activeElement, await locator.elementHandle())
    const item = (text) => menu.getByRole('menuitem').filter({ hasText: text })
    const stage = page.locator('.preview-stage')
    const native = await page.evaluate(() => Object.hasOwn(HTMLElement.prototype, 'popover'))
    const original = await editor.inputValue()
    await button('插入节点').click()
    await item('插入矩形节点').click()
    const dialog = page.locator('.node-edit-dialog[open]')
    const input = dialog.locator('textarea')
    await focus(input)
    assert.equal(await input.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), '新节点')
    await input.fill('独立节点')
    await dialog.getByRole('button', { name: '插入并重绘' }).click()
    await focus(node('newNode1'))
    assert.equal(await node('newNode1').textContent(), '独立节点')
    assert.equal((await editor.inputValue()).split('newNode1').length, 2)
    await button('撤销上一步操作').click()
    await ready()
    assert.equal(await editor.inputValue(), original)
    await node('C').click()
    const toolbar = button('节点操作')
    await toolbar.click()
    await menu.waitFor()
    assert.equal(
      await page.locator('.diagram-context-menu').evaluate((m) => m.hasAttribute('popover')),
      native,
    )
    await focus(toolbar)
    assert.equal(await toolbar.getAttribute('aria-expanded'), 'true')
    await toolbar.click()
    await closed()
    assert.equal(await toolbar.getAttribute('aria-expanded'), 'false')
    await toolbar.press('ArrowDown')
    await focus(item('备注与链接'))
    await press('Escape')
    await closed()
    await focus(toolbar)
    const viewport = page.viewportSize()
    await page.setViewportSize({ width: 1280, height: 460 })
    await node('B').press('Shift+F10')
    await menu.waitFor()
    await page.evaluate(() => window.dispatchEvent(new Event('resize')))
    for (const key of ['End','Home','ArrowUp','ArrowDown']) {
      await press(key)
      await page.waitForFunction(() => {
        const box = document.querySelector('.diagram-context-menu')?.getBoundingClientRect()
        const el = document.activeElement
        const row = el.getBoundingClientRect()
        return el.matches('button[role=menuitem]') && box && box.top >= 0 && box.bottom <= innerHeight &&
          row.top >= box.top && row.bottom <= box.bottom
      })
      if (key === 'End') await shot('menu-end-' + (fallback ? 'manual' : 'native'))
    }
    await page.setViewportSize(viewport)
    await closed()
    await node('B').press('Shift+F10')
    await press('Tab')
    await closed()
    assert.equal(await editor.inputValue(), original)
    await node('C').click({ button: 'right' })
    await item('删除节点').click()
    await focus(dialog.getByRole('button', { name: '取消' }))
    await press('Escape')
    await focus(node('C'))
    assert.equal(await editor.inputValue(), original)

    const source = 'mindmap\n  根\n    甲\n      一\n    乙'
    await load(source)
    await stage.press('Shift+F10')
    await menu.waitFor()
    await press('Escape')
    await closed()
    await focus(stage)
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 3 }),
        fc.array(fc.constantFrom('Home', 'End', 'ArrowUp', 'ArrowDown'), { minLength: 3, maxLength: 8 }),
        async (index, keys) => {
          const current = node('node_' + index)
          await current.press('Shift+F10')
          const commands = menu.locator('button:enabled')
          const count = await commands.count()
          assert.ok(count > 2)
          let position = 0
          await focus(commands.first())
          for (const key of keys) {
            await press(key)
            position =
              key === 'Home'
                ? 0
                : key === 'End'
                  ? count - 1
                  : (position + (key === 'ArrowUp' ? -1 : 1) + count) % count
            assert.equal(
              await commands.nth(position).evaluate((el) => el === document.activeElement),
              true,
              JSON.stringify({ key, index, position, count, fallback }),
            )
          }
          await press('Escape')
          await closed()
          await focus(current)
          assert.equal(await editor.inputValue(), source)
        },
      ),
      { seed: 29812, numRuns: 8, endOnFailure: true },
    )

    await node('node_1').click({ button: 'right' })
    await item('移动到其他').click()
    await focus(dialog.getByLabel('新的父节点', { exact: true }))
    await press('Escape')
    await focus(node('node_1'))
    await node('node_1').click({ button: 'right' })
    await item('新增同级节点').click()
    await focus(input)
    assert.equal(await input.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), '新同级节点')
    await button('插入同级节点并重绘').click()
    await ready()
    await focus(node('node_3'))
    assert.equal(await node('node_3').textContent(), '新同级节点')
    await press('Tab')
    await inline.fill('接着添加')
    await inline.press('Enter')
    await ready()
    await focus(node('node_4'))
    assert.equal(await node('node_4').textContent(), '接着添加')
    assert.equal(await node('node_5').textContent(), '乙')
    console.log(
      'Context menu, focus, cancel and continue using Tab OK',
      fallback ? 'fallback' : 'browser default',
    )
  })

await studio(async ({ editor, page, node, load, button, ready }) => {
  const original = '# 审核\n~~~mermaid\nflowchart LR\n A --> B["客服审核"] --> C["客服审核"]\n style C fill:#dcfce7\n~~~\n# 其他\n~~~mermaid\nflowchart LR\n B[另一图]\n~~~'
  await load(original)
  await node('B').click({ button: 'right' })
  const change = page.getByRole('menuitem', { name: '更换形状' })
  const position = () => page.locator('.diagram-context-menu').evaluate(({ offsetLeft: x, offsetTop: y }) => [x, y])
  const start = await position()
  await change.click()
  const back = page.getByRole('menuitem', { name: '返回节点操作' })
  await back.waitFor({ timeout: 3000 })
  assert.deepEqual(await position(), start)
  await back.click()
  assert.deepEqual(await position(), start)
  const hasFocus = item => item.evaluate(el => el === document.activeElement)
  assert.ok(await hasFocus(change))
  await change.press('ArrowRight')
  await back.waitFor()
  assert.ok(await hasFocus(page.getByRole('menuitem', { name: '圆角节点', exact: true })))
  await page.keyboard.press('ArrowLeft')
  assert.ok(await hasFocus(change))
  assert.equal(await editor.inputValue(), original)
  await change.click()
  await page.getByRole('menuitem', { name: '判断节点', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.code-input').value.includes('B{'))
  await ready()
  assert.equal(await editor.inputValue(), original.replace('B["客服审核"]', 'B{"客服审核"}'))
  await node('B').locator('polygon, path').first().waitFor()
  await button('撤销上一步操作').click()
  await ready()
  assert.equal(await editor.inputValue(), original)
  await node('A').click({ button: 'right' })
  assert.ok(await page.getByRole('menuitem', { name: '更换形状' }).isDisabled())
})
