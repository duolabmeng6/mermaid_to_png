// Record a trusted SVG from the live Mermaid renderer after changing the
// example, theme or renderer. Never collect an existing browser's document.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { reloadSaved, studio } from './studio.mjs'

await studio(async ({ page, node, nodes, editor, ready, shot }) => {
  const asset = 'src/assets/starter.json'
  if (new URL(page.url()).pathname.startsWith('/mermaid_to_png/')) {
    const saved = JSON.parse(await readFile(asset, 'utf8'))
    const compatible = await page.evaluate(({ font, ascent, descent, width }) => {
      if (typeof OffscreenCanvas === 'undefined') return false
      const ctx = new OffscreenCanvas(1, 1).getContext('2d')
      if (!ctx) return false
      ctx.font = font
      const metrics = ctx.measureText('Mg')
      return metrics.fontBoundingBoxAscent === ascent && metrics.fontBoundingBoxDescent === descent &&
        Math.round(ctx.measureText('信息完整吗？').width) === width
    }, saved)
    if (compatible) {
      const engine = Promise.withResolvers()
      await page.route('**/mermaid-default-*.js', async route => { await engine.promise; await route.continue() })
      try {
        await page.reload({ waitUntil: 'commit' })
        await node('A').waitFor()
        await ready()
        assert.equal(await nodes.count(), 6)
        await shot('starter-pending')
      } finally { engine.resolve() }

      // Shell remains editable without a speculative engine download.
      await page.waitForLoadState('networkidle')
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } })
      })
      const requests = []
      page.on('request', request => {
        if (request.url().includes('/mermaid-default-')) requests.push(request.url())
      })
      await page.reload()
      await node('A').waitFor()
      await page.waitForLoadState('networkidle')
      assert.deepEqual(requests, [])
      await node('A').dblclick()
      const label = page.locator('.inline-node-editor')
      await label.fill('提交报销申请')
      await label.press('Enter')
      await node('A').filter({ hasText: '提交报销申请' }).waitFor()
      assert.equal(requests.length, 1)
    }
    const source = 'flowchart LR\n    Mine[我的报销单] --> Paid[已支付]'
    await editor.fill(source)
    await node('Paid').waitFor()
    await reloadSaved(page, source)
    await node('Mine').waitFor()
    assert.equal(await nodes.count(), 2)
    assert.equal(await editor.inputValue(), source)
    await shot('starter-restored')
    console.log('Production starter, first edit and saved document reload passed')
    return
  }
  const template = await page.evaluate(async () => {
    const { defaultDiagramCode } = await import('/src/data/examples.ts')
    const { renderMermaidDiagram, renderKey } = await import('/src/composables/useMermaidRenderer.ts')
    const { readDiagramAppearance } = await import('/src/utils/diagramAppearance.ts')
    const { exportSvg } = await renderMermaidDiagram(defaultDiagramCode, 'indigo')
    const font = getComputedStyle(document.querySelector('.diagram .is-node-editable text')).font
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')
    ctx.font = font
    const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = ctx.measureText('Mg')
    const width = Math.round(ctx.measureText('信息完整吗？').width)
    const key = renderKey(defaultDiagramCode, 'indigo', 'source', readDiagramAppearance())
    const id = 'mermaid-starter'
    return { font, ascent, descent, width, key, id, svg: exportSvg.replaceAll(/mermaid-diagram-\d+-\d+/g, id) }
  })
  if (process.argv.includes('--write')) await writeFile(asset, JSON.stringify(template, null, 2) + '\n')
  const saved = JSON.parse(await readFile(asset, 'utf8'))
  assert.equal(saved.key, template.key)
  if (['ascent', 'descent', 'width'].every(k => saved[k] === template[k])) {
    assert.ok(saved.svg === template.svg, 'Run node scripts/starter-preview.mjs --write against the dev server')
  }
  console.log('Starter SVG matches the live renderer for compatible browser metrics')
})
