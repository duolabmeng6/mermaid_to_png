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
  { engine: 'studio13', url: process.env.STUDIO_V13_URL || 'http://127.0.0.1:5429/layout-bench.html', mode: 'studio' },
  { engine: 'elk13', url: process.env.STUDIO_V13_URL || 'http://127.0.0.1:5429/layout-bench.html', mode: 'elk' },
]
if (process.env.STUDIO_CURRENT_URL)
  plans.push({ engine: 'current13', url: process.env.STUDIO_CURRENT_URL, mode: 'studio' })
// Rotate the starting engine between runs to balance warm-up effects.
const start = plans.findIndex(plan => plan.engine === process.env.STUDIO_FIRST_ENGINE)
if (start > 0) plans.push(...plans.splice(0, start))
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
// Follow the same three branches through a join, a feedback loop and adding a child.
async function checkOrder(page, mode) {
  return page.evaluate(async mode => {
    const scores = { pairs: 0, before: 0, after: 0, stable: 0 }
    const host = document.createElement('div')
    document.body.append(host)
    for (const dir of ['TD', 'BT', 'LR', 'RL']) {
      for (const sequence of ['ABC', 'ACB', 'BAC', 'BCA', 'CAB', 'CBA']) {
        for (const back of [false, true]) {
          const source = ['flowchart ' + dir, 'P[审批]', 'C', 'A', 'B',
            ...Array.from(sequence, id => 'P --> ' + id), 'A --> D', 'C --> D', ...(back ? ['D --> P'] : [])]
          async function order(extra = []) {
            const { svg } = await window.layoutBench(mode, source.concat(extra).join('\n'))
            host.innerHTML = svg
            const coordinate = id => {
              const node = host.querySelector('g.node[data-id="' + id + '"],g.node[id^="bench-flowchart-' + id + '-"]')
              const box = node.getBoundingClientRect()
              return dir === 'LR' || dir === 'RL' ? box.y + box.height / 2 : box.x + box.width / 2
            }
            return [...sequence].sort((a, b) => coordinate(a) - coordinate(b)).join('')
          }
          const before = await order(), after = await order([sequence[2] + ' --> New'])
          scores.pairs++
          scores.before += Number(before === sequence)
          scores.after += Number(after === sequence)
          scores.stable += Number(before === after)
        }
      }
    }
    host.remove()
    return scores
  }, mode)
}
try {
  data.order = {}
  for (const {engine,url,mode} of plans) {
    if (process.env.ORDER_ONLY) {
      const page = await open(url)
      data.order[engine] = await checkOrder(page, mode)
      console.log(engine, data.order[engine])
      await page.close()
      await writeFile(output + '/order.json', JSON.stringify(data.order, null, 2))
      continue
    }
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
      console.log(engine, i, 'warm', median(warm), JSON.stringify(result.warnings ?? []))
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
