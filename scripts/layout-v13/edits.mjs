import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const output = process.argv[2] || 'layout-v13-results'
await mkdir(output, { recursive: true })
const cases = JSON.parse(await readFile('scripts/layout-lab/f4.json', 'utf8'))
const plans = {
  previous: process.env.STUDIO_V13_URL || 'http://127.0.0.1:5429/layout-bench.html',
  current: process.env.STUDIO_CURRENT_URL || 'http://127.0.0.1:5173/scripts/layout-v13/current.html',
}
const viewport = { width: 1440, height: 900 }
const browser = await chromium.launch({ executablePath: process.env.STUDIO_EXECUTABLE || '/usr/bin/chromium' })
const results = { browser: browser.version(), viewport, runs: [] }

// Change the source on every render. Verify the new content outside the timer.
async function run(cases) {
  const host = document.createElement('div')
  const records = []
  for (const [index, base] of cases.entries()) {
    const tail = ['E', 'E', 'E', 'T', 'N95'][index]
    const count = [5, 4, 6, 26, 101][index]
    const results = { color: [], label: [], resize: [], grow: [] }
    for (const action of Object.keys(results)) {
      let chain = tail
      for (let i = 0; i < 12; i++) {
        const color = '#ade' + (100 + i)
        const text = action === 'resize' ? (i % 2 ? '补齐差旅材料重新审批' : '通过') : '审批'
        const title = text + (10 + i)
        chain += ' --> Step' + i + '[' + title + ']'
        let code = tail + ' --> New[' + title + ']'
        if (action === 'color') code = 'style ' + tail + ' fill:' + color
        if (action === 'grow') code = chain
        const { ms, svg } = await window.layoutBench('studio', base + '\n' + code)
        // Inspect the trusted local fixtures, never arbitrary user input.
        host.innerHTML = svg
        const nodes = host.querySelectorAll('g.node')
        const expected = count + (action === 'grow' ? 1 + i : action === 'color' ? 0 : 1)
        if (nodes.length !== expected || !(action === 'color' ? svg.toLowerCase().includes(color) : host.textContent.includes(title)))
          throw new Error('Unexpected output for ' + [index, action, i, expected, nodes.length].join('/'))
        if (i >= 2) results[action].push(+ms.toFixed(2))
      }
    }
    records.push(results)
  }
  return records
}

try {
  for (let n = 0; n < 6; n++) {
    const pair = {}
    const order = Object.entries(plans)
    if (n % 2) order.reverse()
    for (const [name, url] of order) {
      const page = await browser.newPage({ viewport })
      await page.goto(url)
      await page.waitForFunction(() => window.layoutBench)
      pair[name] = await page.evaluate(run, cases)
      assert.equal(pair[name].length, 5)
      await page.close()
    }
    results.runs.push(pair)
    console.log('Completed changed-source pair', n + 1, Object.keys(pair))
    await writeFile(output + '/edits.json', JSON.stringify(results, null, 2))
  }
} finally { await browser.close() }

const median = samples => {
  const sorted = samples.toSorted((a, b) => a - b)
  const middle = sorted.length / 2
  return (sorted[middle - 1] + sorted[middle]) / 2
}
for (const mode of Object.keys(plans)) {
  const totals = {}
  for (const key of Object.keys(results.runs[0][mode][0])) {
    const times = cases.map((_, i) => median(results.runs.map(pair => median(pair[mode][i][key]))))
    totals[key] = Number(times.reduce((a, b) => a + b).toFixed(2))
  }
  console.log(mode, 'five-chart totals (ms)', totals)
}
