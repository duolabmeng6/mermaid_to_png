import assert from 'node:assert/strict'
import { launch } from './launch.mjs'
import { pick, choices } from './picker.mjs'

const browser = await launch()
try {
  for (const fallback of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(8000)
    if (fallback) await page.addInitScript(() => {
      Object.defineProperty(HTMLElement.prototype, 'showPopover', { value: undefined })
      Object.defineProperty(document, 'fullscreenEnabled', { value: false })
    })
    await page.goto(process.env.STUDIO_URL || 'http://localhost:5173')
    await page.locator('.render-status.is-valid').waitFor()
    // Reduced motion must not start transforms on the SVG during measurement.
    const clipped = await page.locator('.diagram > svg').evaluate(svg => {
      const rect = svg.getBoundingClientRect()
      return [...svg.querySelectorAll('.node')].filter(node => {
        const box = node.getBoundingClientRect()
        return box.left < rect.left - 1 || box.right > rect.right + 1 ||
          box.top < rect.top - 1 || box.bottom > rect.bottom + 1
      }).map(node => node.textContent)
    })
    assert.deepEqual(clipped, [])
    const select = name => page.getByRole('combobox', { name, exact: true })
    const theme = select('图表主题')
    const panel = page.locator('.choice-panel')
    const options = panel.getByRole('option')
    const active = () => theme.evaluate(element => {
      const id = element.getAttribute('aria-activedescendant')
      return id && document.getElementById(id)?.dataset.value
    })
    const shot = async name => {
      if (!fallback && process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
    }
    async function inside() {
      await panel.waitFor()
      const bounds = await panel.boundingBox()
      const viewport = page.viewportSize()
      assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width &&
        bounds.y + bounds.height <= viewport.height, JSON.stringify(bounds))
    }
    assert.equal(await page.locator('select').count(), 0)
    await theme.press('Enter')
    await inside()
    assert.equal(await options.count(), 17)
    assert.equal(await panel.getByRole('group').count(), 5)
    assert.equal(await panel.locator('.swatch i').count(), 51)
    assert.equal(await active(), 'indigo')
    await shot('theme-gallery')
    await theme.press('ArrowRight')
    assert.equal(await active(), 'indigo-dark')
    await theme.press('ArrowDown')
    assert.equal(await active(), 'base')
    await theme.press('End')
    assert.equal(await active(), 'sunset-orange')
    await theme.press('Escape')
    await panel.waitFor({ state: 'detached' })
    assert.equal(await theme.getAttribute('value'), 'indigo')
    await theme.press('Space')
    await theme.press('End')
    await theme.press('Enter')
    assert.equal(await theme.getAttribute('value'), 'sunset-orange')
    await theme.click()
    await theme.press('Home')
    await theme.press('Enter')
    const background = select('图片背景')
    const warning = page.getByText(/深色主题建议/)
    await background.click()
    await inside()
    await panel.getByRole('option', { name: '透明' }).click()
    assert.equal(await background.getAttribute('value'), 'transparent')
    assert.ok(!await warning.isVisible())
    await pick(theme, 'dark')
    assert.ok(await warning.isVisible())
    await pick(background, 'white')
    assert.ok(await warning.isVisible())
    await pick(background, 'theme')
    assert.ok(!await warning.isVisible())
    await pick(theme, 'default')
    await theme.click()
    await select('流程图排版').click()
    assert.equal(await panel.count(), 1)
    await page.locator('.code-input').focus()
    await panel.waitFor({ state: 'detached' })
    await page.getByRole('button', { name: '导出 PNG', exact: true }).click()
    await select('PNG 清晰度').click()
    await inside()
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'detached' })
    assert.ok(await page.locator('.png-preview-dialog[open]').isVisible())
    await pick(select('PNG 四周留白'), '16')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '全屏预览', exact: true }).click()
    await page.getByRole('button', { name: '退出全屏', exact: true }).waitFor()
    await theme.click()
    await inside()
    // Firefox can consume Escape at the OS fullscreen boundary without
    // dispatching a keydown to the web page.
    await page.evaluate(() => {
      window.addEventListener('keydown', e => { if (e.key === 'Escape') window.sawEscape = true }, true)
    })
    await theme.press('Escape')
    await panel.waitFor({ state: 'detached' })
    const exit = page.getByRole('button', { name: '退出全屏', exact: true })
    if (fallback || await page.evaluate(() => window.sawEscape)) assert.ok(await exit.isVisible())
    if (await exit.isVisible()) await exit.click()
    await page.getByRole('button', { name: '全屏预览', exact: true }).waitFor()
    await theme.click()
    await theme.press('Tab')
    await panel.waitFor({ state: 'detached' })
    assert.deepEqual(errors, [])
    await page.close()
    console.log('Studio selectors · swatches, keyboard, dialogs and fullscreen OK', fallback ? 'fallback' : 'native')
  }
} finally { await browser.close() }
import { studio, reloadSaved } from './studio.mjs'
await studio(async ({page,load,editor,ready,node,button})=>{
 const code = 'flowchart LR\n A[确认申请材料是否完整并完成后续审核] -.-> B{通过吗}\n style A fill:#ffeded,stroke:#dd4422'
 await load(code)
 await page.locator('[aria-controls=diagram-appearance-panel]').click()
 await button('手绘').click()
 await ready()
 const theme=page.getByRole('combobox',{name:'图表主题'})
 const values = await choices(theme)
 assert.equal(values.length,17)
 for (const value of values) {
   await pick(theme,value)
   await ready()
   assert.equal(await node('A').getAttribute('data-look'),'handDrawn')
   assert.equal(await page.locator('.diagram path.edge-hit-area').count(),1)
 }
 await node('B').click()
 await page.getByRole('group',{name:'节点快捷操作'}).waitFor()
 await page.locator('.diagram path.edge-hit-area').press('Enter')
 await page.getByLabel('连接线文字',{exact:true}).waitFor()
 await page.keyboard.press('Escape')
 await reloadSaved(page, code, 'handDrawn')
 await ready()
 assert.equal(await node('A').getAttribute('data-look'),'handDrawn')
 await page.locator('[aria-controls=diagram-appearance-panel]').click()
 await button('标准').click()
 await ready()
 assert.notEqual(await node('A').getAttribute('data-look'),'handDrawn')
 assert.equal(await editor.inputValue(),code)
 await button('撤销排版').click()
 await ready()
 assert.equal(await node('A').getAttribute('data-look'),'handDrawn')
 console.log('17 themes, rough targets, reload, classic and undo OK')
})
