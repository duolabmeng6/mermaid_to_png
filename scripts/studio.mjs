import { readFile } from 'node:fs/promises'
import { launch, openStudio } from './launch.mjs'
import assert from 'node:assert/strict'

// Locate the control under the ordinary UI timeout. Edge can finish accepting
// a download later, especially when scanning the first file on a fresh runner.
export async function downloadFrom(control) {
  await control.waitFor()
  return captureDownload(control.page(), () => control.click())
}

export async function downloadBytes(control) {
  return readFile(await (await downloadFrom(control)).path())
}

export async function captureDownload(page, start) {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), start()])
  const failure = await file.failure()
  assert.ok(!failure, file.suggestedFilename() + ' failed to download: ' + failure)
  return file
}

// Browser resize delivery errors reach window.error without a pageerror event.
export async function checkResize(page) {
  const issues = await page.evaluateHandle(() => {
    const log = []
    window.addEventListener('error', e => {
      if (e.message?.includes('ResizeObserver')) log.push(e.message)
    })
    return log
  })
  return async () => assert.deepEqual(await issues.jsonValue(), [])
}

/** One disposable PC profile per scenario. Never open the user's normal Chrome profile. */
export async function studio(test, beforeOpen) {
  const browser = await launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await beforeOpen?.(page)
    await openStudio(page)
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

// These actions have solid sRGB backgrounds or two-stop gradients. Check both ends.
export async function checkActionContrast(button) {
  await button.hover()
  const ratios = await button.evaluate(async element => {
    const luminance = rgb => {
      const [r, g, b] = rgb.match(/\d+/g).map(value => {
        const x = Number(value) / 255
        return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4
      })
      return .05 + .2126 * r + .7152 * g + .0722 * b
    }
    await Promise.all(element.getAnimations().map(animation => animation.finished))
    const { color, backgroundColor, backgroundImage } = getComputedStyle(element)
    const text = luminance(color)
    const fill = backgroundImage === 'none' ? backgroundColor : backgroundImage
    return (fill.match(/rgb\([^)]+\)/g) ?? []).map(rgb => {
      const ratio = luminance(rgb) / text
      return Math.max(ratio, 1 / ratio)
    })
  })
  assert.ok(ratios.length && Math.min(...ratios) >= 4.5, 'hover contrast ' + ratios)
}
