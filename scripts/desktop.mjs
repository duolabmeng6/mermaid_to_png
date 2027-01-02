import { pick } from './picker.mjs'
import assert from 'node:assert/strict'
import * as fc from 'fast-check'
import { checkResize, downloadFrom, studio } from './studio.mjs'

const pc = fc.record({
  width: fc.integer({ min: 1280, max: 1920 }),
  height: fc.integer({ min: 720, max: 1080 }),
})
const minPC = { width: 1280, height: 720 }
const options = { numRuns: 8, seed: 192087, endOnFailure: true }

await studio(async ({ page, button, editor, node, nodes, load, ready, shot, exportSvg }) => {
  const stage = page.locator('.preview-stage')
  const zoom = page.getByLabel('预览缩放', { exact: true })
  const frame = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const panel = page.locator('.preview-panel')
  const keyHelp = button('快捷键')
  const sheet = page.locator('.shortcut-help__panel')
  await fc.assert(
    fc.asyncProperty(pc, fc.boolean(), async (screen, escape) => {
      await page.setViewportSize(screen)
      const initial = await stage.boundingBox()
      await keyHelp.click()
      await sheet.locator('kbd').first().waitFor()
      const bounds = await sheet.boundingBox()
      assert.ok(
        bounds &&
          bounds.y >= 0 &&
          bounds.y + bounds.height <= screen.height &&
          bounds.x >= 0 &&
          bounds.x + bounds.width <= screen.width,
      )
      assert.equal(
        await keyHelp.evaluate((el) => el.closest('header').classList.contains('app-header')),
        true,
      )
      assert.deepEqual(await stage.boundingBox(), initial)
      for (const key of ['Tab', 'Enter', 'Shift', '退格', 'F10', 'Esc', 'PageDown', '滚轮'])
        assert.ok((await sheet.innerText()).includes(key))
      if (escape) await page.keyboard.press('Escape')
      else await editor.click()
      await sheet.waitFor({ state: 'hidden' })
      const preview = await panel.boundingBox()
      await button('收起源码面板').click()
      assert.ok((await panel.boundingBox()).width > preview.width + 300)
      await button('展开源码面板').click()
      assert.deepEqual(await panel.boundingBox(), preview)
      const sizes = await page.evaluate(() =>
        ['.app-header', '.editor-header', '.preview-header'].map(
          (q) => document.querySelector(q).getBoundingClientRect().height,
        ),
      )
      assert.deepEqual(sizes, [60, 48, 48])
    }),
    options,
  )
  await page.setViewportSize(minPC)
  // Selection, multiple selection and the inline editor must not make the
  // settings strip wrap. These include widths at both previous breakpoints.
  await button('收起源码面板').click()
  await frame()
  const finish = button('完成绘图')
  const top = await finish.boundingBox()
  const bar = page.locator('.settings-bar')
  assert.ok((await bar.boundingBox()).height < 52, 'canvas toolbar should fit a single row')
  const find = page.getByLabel('查找节点', { exact: true })
  await pick(zoom, '1.25')
  await find.fill('审批')
  await frame()
  assert.deepEqual(await finish.boundingBox(), top)
  assert.ok((await bar.boundingBox()).height < 52)
  await stage.focus()
  await page.keyboard.press('Control+f')
  assert.deepEqual(await find.evaluate(el => [el === document.activeElement, el.selectionStart, el.selectionEnd]), [true, 0, 2])
  await page.keyboard.type('not on canvas')
  await page.keyboard.press('Escape')
  assert.equal(await find.inputValue(), '')
  assert.ok(await stage.evaluate(el => el === document.activeElement))
  await page.keyboard.press('Tab')
  await page.locator('.edge-hit-area:focus').waitFor({ state: 'attached' })
  await page.keyboard.press('Meta+f')
  await page.locator('.node-search input:focus').waitFor()
  await page.keyboard.insertText('需求')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.press('Escape')
  assert.ok(await node('D').evaluate(el => el === document.activeElement))
  await page.keyboard.press('Control+f')
  await page.locator('.node-search input:focus').waitFor()
  await page.keyboard.insertText('需求')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  assert.ok(await node('A').evaluate(el => el === document.activeElement))
  await button('重新适应窗口').click()
  await button('展开源码面板').click()
  const source = await editor.inputValue()
  assert.ok(await editor.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'f', ctrlKey: true, bubbles: true, cancelable: true,
  }))))
  const inline = page.locator('.inline-node-editor')
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 1280, max: 2560 }),
      fc.boolean(),
      fc.boolean(),
      async (width, multi, collapsed) => {
        await page.setViewportSize({ width, height: 720 })
        await editor.fill(
          multi ? '~~~mermaid\n' + source + '\n~~~\n~~~mermaid\ngraph TD\nP --> Q\n~~~' : source,
        )
        await ready()
        if (collapsed) await button('收起源码面板').click()
        await frame()
        await stage.click({ position: { x: 4, y: 4 } })
        const initial = await stage.boundingBox()
        const original = await node('B').boundingBox()
        await node('B').click()
        await frame()
        assert.deepEqual(await stage.boundingBox(), initial)
        // The selected stroke can grow on either side of the same center.
        const selected = await node('B').boundingBox()
        assert.ok(Math.abs(selected.x + selected.width / 2 - original.x - original.width / 2) < 0.5)
        assert.ok(Math.abs(selected.y + selected.height / 2 - original.y - original.height / 2) < 0.5)
        await node('D').click({ modifiers: ['Shift'] })
        await frame()
        assert.deepEqual(await stage.boundingBox(), initial)
        await node('B').click()
        await page.keyboard.press('Tab')
        await inline.waitFor()
        await frame()
        assert.deepEqual(await stage.boundingBox(), initial)
        await inline.press('Escape')
        if (collapsed) await button('展开源码面板').click()
      },
    ),
    {
      ...options,
      numRuns: 12,
      examples: [
        [1280, true, true],
        [1440, true, true],
        [1780, false, false],
        [2048, false, false],
        [1840, true, false],
      ],
    },
  )
  await page.setViewportSize(minPC)
  const graph =
    'flowchart TD\n' +
    Array.from({ length: 16 }, (_, i) => 'Root --> S' + i).join('\n') +
    '\n' +
    Array.from({ length: 10 }, (_, i) => (i ? 'T' + i : 'S7') + ' --> T' + (i + 1)).join('\n')
  await load(graph)
  await pick(zoom, '1')
  await frame()
  await button('小地图').click()
  const overview = button('点击小地图定位')
  await page.keyboard.press('Tab')
  assert.ok(await overview.evaluate(el => el === document.activeElement))
  await overview.locator('img').evaluate(img => img.decode())
  const map = await overview.boundingBox()
  assert.ok(map.width >= 44 && map.height >= 44, 'the map needs a visible, clickable surface')
  const point = { x: Math.round(map.width * .62), y: Math.round(map.height * .57) }
  await overview.click({ position: point })
  await frame()
  const viewportCenter = () => stage.evaluate(el => {
    const box = el.querySelector('.diagram').getBoundingClientRect(), view = el.getBoundingClientRect()
    return [(view.left + el.clientLeft + el.clientWidth / 2 - box.left) / box.width,
      (view.top + el.clientTop + el.clientHeight / 2 - box.top) / box.height]
  })
  const center = await viewportCenter()
  assert.ok(Math.abs(center[0] - .62) < .02 && Math.abs(center[1] - .57) < .02, center.join(','))
  await shot('desktop-map')
  await overview.press('Enter')
  await frame()
  assert.ok((await viewportCenter()).every(p => Math.abs(p - .5) < .01))
  await overview.press('ArrowRight')
  assert.ok((await viewportCenter())[0] > .51)
  await button('小地图').click()
  // Moving a selected node across the viewport must not remeasure all of its peers.
  await node('S7').evaluate(el => el.scrollIntoView({ block: 'center', inline: 'center' }))
  await node('S7').click()
  await frame()
  const pan = await stage.evaluate(el => {
    const bar = el.querySelector('.node-quick'), peer = el.querySelector('g[data-id="S3"]')
    const start = el.scrollLeft, rect = peer.getBoundingClientRect.bind(peer)
    let reads = 0
    peer.getBoundingClientRect = () => { reads++; return rect() }
    try {
      const view = el.getBoundingClientRect()
      const at = [0, 32, 64, -32, -64, 0].map(offset => {
        el.scrollLeft = start + offset
        el.dispatchEvent(new Event('scroll'))
        const { x, y, right, bottom } = bar.getBoundingClientRect()
        if (getComputedStyle(bar).visibility !== 'visible' || x < view.left || y < view.top ||
          right > view.right || bottom > view.bottom) throw Error('Toolbar left the preview')
        return [x, y]
      })
      return { at, reads }
    } finally { delete peer.getBoundingClientRect }
  })
  assert.deepEqual(pan.at.at(-1), pan.at[0])
  assert.notDeepEqual(pan.at[1], pan.at[0])
  assert.equal(pan.reads, 0)
  await page.keyboard.press('Escape')
  await button('回到左上角').click()
  await frame()
  const scroll = () => stage.evaluate((s) => [s.scrollLeft, s.scrollTop])
  await stage.focus()
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('PageDown')
  await frame()
  const [x, y] = await scroll()
  assert.ok(x >= 220 && y > 220)
  // Only consume keys that move the preview. At either boundary the host
  // page must receive the original unhandled key.
  const handled = await stage.evaluate(el => {
    function send(key) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      el.dispatchEvent(event)
      return event.defaultPrevented
    }
    el.scrollTo(0, 0)
    const origin = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Home'].map(send)
    const moved = ['ArrowRight', 'ArrowDown', 'PageDown', 'PageUp', 'ArrowLeft'].map(send)
    el.scrollTo(el.scrollWidth, el.scrollHeight)
    return { origin, moved, end: ['ArrowRight', 'ArrowDown', 'PageDown'].map(send) }
  })
  assert.deepEqual(handled.origin, Array(4).fill(false))
  assert.deepEqual(handled.moved, Array(5).fill(true))
  assert.deepEqual(handled.end, Array(3).fill(false))
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 65, max: 450 }),
      fc.integer({ min: 50, max: 350 }),
      async (left, top) => {
        await stage.evaluate((s, [left, top]) => s.scrollTo(left, top), [left, top])
        await frame()
        const previous = await scroll()
        const text = graph + '\n%% ' + left + ' ' + top
        await editor.fill(text)
        await ready()
        await frame()
        assert.deepEqual(await scroll(), previous)
        assert.equal(await zoom.getAttribute('value'), '1')
        const oldSvg = await page.locator('.diagram svg').getAttribute('id')
        await editor.fill('flowchart LR\n X[')
        await page.locator('.render-status.is-error').waitFor()
        assert.equal(await page.locator('.diagram svg').getAttribute('id'), oldSvg)
        assert.ok((await exportSvg.isDisabled()) && (await button('导出 PNG').isDisabled()))
        await editor.fill(text)
        await ready()
        await frame()
        assert.deepEqual(await scroll(), previous)
      },
    ),
    { ...options, numRuns: 4 },
  )
  await button('回到左上角').click()
  await frame()
  assert.deepEqual(await scroll(), [0, 0])
  await pick(zoom, 'fit')
  await frame()
  await stage.evaluate(stage => {
    const old = stage.querySelector('.diagram svg')
    const observer = new MutationObserver(() => {
      const svg = stage.querySelector('.diagram svg')
      if (!svg || svg === old || !svg.querySelector('.is-node-editable')) return
      observer.disconnect()
      window.fitOnEdit = [svg, svg.parentElement].map(el => el.getBoundingClientRect().height)
    })
    observer.observe(stage, { childList: true, attributes: true, subtree: true })
  })
  await load('flowchart TD\nAA[第一] --> BB[第二]\nAA --> CC[第三]')
  const [svgHeight, containerHeight] = await page.evaluate(() => window.fitOnEdit)
  assert.ok(Math.abs(svgHeight - containerHeight) < 1, 'first editable frame must fit the new diagram')
  await frame()
  await stage.evaluate(stage => {
    const diagram = stage.querySelector('.diagram')
    window.fitChanges = new MutationObserver(records => { window.fitWrites += records.length })
    window.fitWrites = 0
    window.fitChanges.observe(diagram, { attributeFilter: ['style'] })
  })
  await load('flowchart TD\nAA[开始] --> BB[第二]\nAA --> CC[第三]')
  await frame()
  assert.equal(await page.evaluate(() => {
    window.fitChanges.disconnect()
    return window.fitWrites
  }), 0, 'renaming a node at the same size should not reset the canvas height')
  const isSelected = () =>
    nodes.evaluateAll((items) =>
      items
        .filter((n) => n.getAttribute('aria-pressed') === 'true')
        .map((n) => n.dataset.id)
        .sort(),
    )
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.tuple(fc.constantFrom('AA', 'BB', 'CC'), fc.constantFrom('Shift', 'Control', 'Meta', '')), {
        minLength: 3,
        maxLength: 7,
      }),
      async (steps) => {
        await stage.click({ position: { x: 4, y: 4 } })
        const selected = new Set()
        for (const [id, key] of steps) {
          await node(id).click({ modifiers: key ? [key] : [] })
          if (!key) selected.clear()
          if (!selected.delete(id)) selected.add(id)
          assert.deepEqual(await isSelected(), [...selected].sort())
          assert.ok(
            await node(id).evaluate(
              (n) =>
                document.activeElement === n &&
                getComputedStyle(n).cursor === 'pointer' &&
                getComputedStyle(n).userSelect === 'none' &&
                !window.getSelection().toString(),
            ),
          )
        }
      },
    ),
    { ...options, numRuns: 5 },
  )
  // Exercise both browser fullscreen and the case where the browser rejects the request.
  const inView = async id => {
    await frame()
    const [view, item] = await Promise.all([stage.boundingBox(), node(id).boundingBox()])
    assert.ok(item.x >= view.x - 1 && item.y >= view.y - 1 &&
      item.x + item.width <= view.x + view.width + 1 && item.y + item.height <= view.y + view.height + 1,
      JSON.stringify({ id, item, view }))
  }
  // In split view the minimap button must not wrap during fullscreen exit.
  const checkMap = await checkResize(page)
  await page.clock.install()
  for (const fallback of [false, true]) {
    await load((fallback ? 'flowchart TD\n' : 'flowchart LR\n') + Array.from({ length: 40 }, (_, i) =>
      'A[提交申请] --> Step' + i + '[第' + (i + 1) + '期主管审核]').join('\n'))
    await pick(zoom, '1')
    await find.fill('第40期')
    await find.press('Enter')
    await inView('Step39')
    if (fallback)
      await panel.evaluate((el) => {
        el.requestFullscreen = () => Promise.reject(new Error('fullscreen rejected in test'))
      })
    await button('全屏预览').click()
    await page.locator('.preview-stage:focus').waitFor()
    assert.equal(await panel.evaluate((el) => el === document.fullscreenElement), !fallback)
    await inView('Step39')
    const bar = page.locator('.settings-bar')
    const initial = await stage.boundingBox()
    assert.equal((await bar.boundingBox()).height, 44)
    const field = bar.getByLabel('查找节点')
    await field.fill('第40期')
    await field.press('Enter')
    await inView('Step39')
    await page.clock.fastForward(5200)
    assert.ok(
      await field.evaluate(
        (el) =>
          el === document.activeElement && getComputedStyle(el.closest('.settings-bar')).opacity === '1',
      ),
    )
    await stage.focus()
    await page.mouse.move(500, 400)
    await page.clock.fastForward(5200)
    await page.locator('.is-fullscreen-header-hidden').waitFor()
    const full = await stage.boundingBox()
    assert.ok(full.height >= initial.height + 91, JSON.stringify({ initial, full }))
    await page.keyboard.press('Control+f')
    await page.locator('.node-search input:focus').waitFor()
    await page.locator('.is-fullscreen-header-hidden').waitFor({ state: 'detached' })
    assert.equal(await field.evaluate(el => getComputedStyle(el.closest('.settings-bar')).opacity), '1')
    await stage.focus()
    await page.clock.fastForward(5200)
    await page.locator('.is-fullscreen-header-hidden').waitFor()
    await page.mouse.move(500, 2)
    await page.locator('.is-fullscreen-header-hidden').waitFor({ state: 'detached' })
    assert.deepEqual(await stage.boundingBox(), initial)
    await downloadFrom(exportSvg)
    const toast = page.locator('#preview-toast-host .toast--success')
    await toast.waitFor()
    await page.clock.fastForward(300)
    assert.equal(await page.locator('#preview-toast-host').count(), 1)
    assert.ok(
      await toast.evaluate((el) => {
        const box = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(box.x + 15, box.y + 15))
      }),
    )
    await shot(fallback ? 'desktop-fallback' : 'desktop-fullscreen')
    if (fallback) await page.keyboard.press('Escape')
    else await button('退出全屏').click()
    await button('全屏预览').waitFor()
    assert.equal(await page.evaluate(() => document.body.style.overflow), '')
    await inView('Step39')
    await button('回到左上角').click()
    await frame()
    assert.deepEqual(await scroll(), [0, 0])
    // A manual pan takes priority over an off-screen selection.
    await button('全屏预览').click()
    await page.locator('.preview-stage:focus').waitFor()
    await frame()
    assert.deepEqual(await scroll(), [0, 0])
    await button('退出全屏').click()
    await button('全屏预览').waitFor()
    await frame()
    assert.deepEqual(await scroll(), [0, 0])
  }
  await checkMap()
  console.log('Desktop sizes, shortcuts, viewport, selection and fullscreen OK')
})
