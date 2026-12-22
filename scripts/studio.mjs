import { launch } from './launch.mjs'
import assert from 'node:assert/strict'

/** One disposable PC profile per scenario. Never open the user's normal Chrome profile. */
export async function studio(test) {
  const browser = await launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(process.env.STUDIO_URL || 'http://localhost:5173')
    const editor = page.locator('.code-input')
    const nodes = page.locator('.diagram .is-node-editable')
    const node = (id) => nodes.and(page.locator('[data-id="' + id + '"]'))
    const inline = page.locator('.inline-node-editor')
    const button = (name) => page.getByRole('button', { name, exact: true })
    const exportSvg = button('导出 SVG')
    const ready = async () => {
      await page.locator('.render-status.is-valid').waitFor()
      await exportSvg.click({ trial: true })
    }
    const load = async (source) => {
      const previous = await page.locator('.diagram svg').first().getAttribute('id')
      await editor.fill(source)
      await page.waitForFunction((id) => document.querySelector('.diagram svg')?.id !== id, previous)
      await ready()
    }
    const shot = async (name) => {
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
    }
    await nodes.first().waitFor()
    await test({ page, editor, nodes, node, inline, button, exportSvg, ready, load, shot })
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}

// Rendering can finish before the debounced local save. Reload tests verify
// persistence after save, independently of the unload tests.
export async function reloadSaved(page, code, look) {
  await page.waitForFunction(({ code, look }) => {
    const library = JSON.parse(localStorage.getItem('mermaid-image-studio:documents:v1'))
    const active = library?.documents.find(doc => doc.id === library.activeId)
    return active?.code === code && (!look || active.settings.nodeSizing.look === look)
  }, { code, look })
  await page.reload()
}
