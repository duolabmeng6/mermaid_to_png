import { chromium } from 'playwright-core'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const output = process.argv[2] || 'layout-v13-results'
await mkdir(output, { recursive: true })
const cases = JSON.parse(await readFile('scripts/layout-lab/f4.json', 'utf8'))
const browser = await chromium.launch({ executablePath: process.env.STUDIO_EXECUTABLE || '/usr/bin/chromium' })
const viewport = { width: 1440, height: 900 }
const data = { browser: browser.version(), viewport, engines: {} }
const plans = [
  { engine: 'dagre11', url: process.env.STUDIO_V11_URL || 'http://127.0.0.1:5428/layout-bench.html', mode: 'dagre' },
  { engine: 'layered13', url: process.env.STUDIO_V13_URL || 'http://127.0.0.1:5429/layout-bench.html', mode: 'layered' },
  { engine: 'elk13', url: process.env.STUDIO_V13_URL || 'http://127.0.0.1:5429/layout-bench.html', mode: 'elk' },
]
const median = values => [...values].sort((a,b) => a-b)[Math.floor(values.length / 2)]
async function open(url) {
  const page = await browser.newPage({ viewport })
  page.on('pageerror', error => console.error('PAGE ERROR', error.message))
  await page.goto(url)
  await page.waitForFunction(() => typeof window.layoutBench === 'function')
  return page
}
async function measure(page, mode, input) {
  return page.evaluate(async ({mode, input}) => window.layoutBench(mode,input), {mode,input})
}
try {
  for (const {engine,url,mode} of plans) {
    data.engines[engine] = []
    const page = await open(url)
    for (let i = 0; i < cases.length; i++) {
      for (let n = 0; n < 2; n++) await measure(page,mode,cases[i])
      const warm = []
      let result
      for (let n = 0; n < 5; n++) {
        result = await measure(page,mode,cases[i])
        warm.push(Number(result.ms.toFixed(2)))
      }
      assert.ok(result.svg.includes('<svg'))
      await writeFile(`${output}/${engine}${i}.svg`, result.svg)
      data.engines[engine].push({warm, warmMedian:median(warm), warnings:result.warnings})
      console.log(engine, i, 'warm', median(warm), JSON.stringify(result.warnings))
      await writeFile(`${output}/timing.json`, JSON.stringify(data,null,2))
    }
    await page.close()
    for (let i = 0; i < cases.length; i++) {
      const cold = []
      for (let n = 0; n < 3; n++) {
        const fresh = await open(url)
        const result = await measure(fresh,mode,cases[i])
        cold.push(Number(result.ms.toFixed(2)))
        await fresh.close()
      }
      Object.assign(data.engines[engine][i], {cold, coldMedian:median(cold)})
      console.log(engine, i, 'cold', median(cold))
      await writeFile(`${output}/timing.json`, JSON.stringify(data,null,2))
    }
  }
} finally { await browser.close() }
