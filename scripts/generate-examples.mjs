// Run against pnpm dev after changing an example. Keep rendering out of the gallery's critical path.
import { mkdir, writeFile } from 'node:fs/promises'
import { launch } from './launch.mjs'

const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.goto(process.env.STUDIO_URL || 'http://localhost:5173')
  await page.locator('.render-status.is-valid').waitFor()
  const ids = await page.evaluate(async selected => {
    const { gallery } = await import('/src/data/gallery.ts')
    const { extractMermaidBlocks } = await import('/src/utils/extractMermaidBlocks.ts')
    const { renderMermaidDiagram } = await import('/src/composables/useMermaidRenderer.ts')
    const { createSvgBlob } = await import('/src/utils/exportDiagram.ts')
    const results = []
    for (const { id, code } of gallery) {
      if (selected.length && !selected.some(key => key.endsWith('-') ? id.startsWith(key) : id === key)) continue
      const blocks = extractMermaidBlocks(code)
      if (!blocks.length) throw Error(id)
      const { svg } = await renderMermaidDiagram(blocks[0].code, 'default').catch(error => { throw Error(id + ' ' + error) })
      const img = new Image()
      img.src = URL.createObjectURL(createSvgBlob(svg, '#ffffff'))
      await img.decode()
      const scale = Math.min(440 / img.naturalWidth, 240 / img.naturalHeight)
      img.width = Math.round(img.naturalWidth * scale)
      img.height = Math.round(img.naturalHeight * scale)
      img.dataset.sample = id
      img.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;display:none;background:white'
      document.body.append(img)
      results.push(id)
    }
    return results
  }, process.argv.slice(2))
  await mkdir('src/assets/examples', { recursive: true })
  for (const id of ids) {
    const sample = page.locator('[data-sample="' + id + '"]')
    await sample.evaluate(img => { img.style.display = 'block' })
    const png = await sample.screenshot()
    const data = await sample.evaluate(async (element, encoded) => {
      element.remove()
      const img = new Image()
      img.src = 'data:image/png;base64,' + encoded
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      canvas.getContext('2d').drawImage(img, 0, 0)
      return canvas.toDataURL('image/webp', .94)
    }, png.toString('base64'))
    if (!data.startsWith('data:image/webp;')) throw Error(id)
    await writeFile('src/assets/examples/' + id + '.webp', Buffer.from(data.split(',')[1], 'base64'))
  }
  console.log('Generated', ids.length, 'example previews')
} finally { await browser.close() }
