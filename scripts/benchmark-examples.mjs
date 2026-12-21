import { launch } from './launch.mjs'

const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.goto(process.env.STUDIO_URL || 'http://localhost:5173')
  await page.locator('.render-status.is-valid').waitFor()
  await page.waitForLoadState('networkidle')
  for (const run of ['first', 'reopen']) {
    const times = await page.evaluate(async () => {
      performance.clearResourceTimings()
      const start = performance.now()
      document.querySelector('.example-label').click()
      const result = {}
      while (performance.now() - start < 90000) {
        await new Promise(requestAnimationFrame)
        const ms = Math.round(performance.now() - start)
        const images = [...document.querySelectorAll('.samples img')]
        const ready = img => img.naturalWidth > 0
        if (document.querySelector('.samples')) result.dialog ??= ms
        if (images.length >= 8 && images.slice(0, 8).every(ready)) result.firstEight ??= ms
        if (result.firstEight && !result.requestedAll) {
          images.forEach(img => { img.loading = 'eager' })
          result.requestedAll = ms
        }
        if (images.length === 123 && images.every(ready)) {
          return { ...result, all: ms, scripts: performance.getEntriesByType('resource').filter(e => e.name.endsWith('.js')).length }
        }
      }
      throw Error('Gallery did not finish')
    })
    console.log(run, times)
    await page.keyboard.press('Escape')
    await page.locator('.samples').waitFor({ state: 'detached' })
  }
} finally { await browser.close() }
