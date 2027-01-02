// Exercise every quick example through the same renderer as the editor.
// Run against `pnpm dev`, which exposes the source modules used below.
import assert from 'node:assert/strict'
import { launch } from './launch.mjs'

const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:5173/')
  await page.locator('.render-status.is-valid').waitFor()
  const results = await page.evaluate(async () => {
    const { gallery } = await import('/src/data/gallery.ts')
    const { extractMermaidBlocks } = await import('/src/utils/extractMermaidBlocks.ts')
    const { renderMermaidDiagram } = await import('/src/composables/useMermaidRenderer.ts')
    const { createRasterBlob, createSvgBlob } = await import('/src/utils/exportDiagram.ts')
    const { officeDiagram } = await import('/src/utils/officeDiagram.ts')
    const pixels = async file => {
      const image = new Image()
      image.src = URL.createObjectURL(file)
      try {
        await image.decode()
        const { naturalWidth: w, naturalHeight: h } = image
        if (!w || !h) throw Error('空白图表')
        const scale = Math.min(1, 420 / w, 280 / h)
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(w * scale)
        canvas.height = Math.ceil(h * scale)
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
        return w + ',' + h + ',' + canvas.toDataURL()
      } finally { URL.revokeObjectURL(image.src) }
    }
    const output = []
    for (const { id, code } of gallery) {
      try {
        const blocks = extractMermaidBlocks(code)
        if (!blocks.length) throw Error('没有可渲染图表')
        for (const block of blocks) {
          const { svg, dimensions, exportSvg } = await renderMermaidDiagram(block.code, 'default')
          const color = '#f8fafc'
          const reference = await pixels(createSvgBlob(svg, color))
          if (await pixels(createRasterBlob(svg, dimensions, color)) !== reference) throw Error('预览与导出图像不一致')
          const chart = officeDiagram(block.code, exportSvg, color)
          if (await pixels(new Blob([chart.svg], { type:'image/svg+xml' })) !== reference)
            throw Error('交付预览与导出图像不一致')
        }
        output.push({ id, ok: true })
      } catch (error) { output.push({ id, ok: false, error: String(error) }) }
    }
    return output
  })
  const errors = results.filter(result => !result.ok)
  assert.ok(results.length >= 100, `Missing quick examples: ${results.length}`)
  assert.ok(results.filter(result => /^cn-\d+$/.test(result.id)).length >= 83, 'Missing translated examples')
  assert.deepEqual(errors, [], JSON.stringify(errors, null, 2))
  console.log(`Rendered and decoded ${results.length} quick examples`)
} finally { await browser.close() }
