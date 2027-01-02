// From the repository root, compare two locally served production builds.
// Node 20.19+, pnpm dependencies installed, same Chrome channel as pnpm run profile.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { accessSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { preview } from 'vite'

const daily = 'switch4DOM switch40DOM pasteDOM openPNGDOM reopenPNGDOM zip8 repeatZip8 tabBranchRAF largeDOM insertText select'.split(' ')
const journey = 'assistant tableOpen tableGraph textPreview useText smallEdit runOpen runNext libraryThumb document exampleList example share sop slide'.split(' ')
const extras = 'firstDiagram renameRAF place TDmedianMs TDp95Ms LRmedianMs LRp95Ms'.split(' ')
const resources = ['jsFiles', 'jsDecodedBytes', 'jsEncodedBytes']
const median = values => {
  const a = values.toSorted((x, y) => x - y)
  return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2
}

export function sample(log) {
  const run = Object.fromEntries(Array.from(log('profile').matchAll(/^([\w-]+) ([\d.]+) \[/gm), m => [m[1], Number(m[2])]))
  const editor = log('profile-editor')
  run.insertText = +editor.match(/^5000 Chrome insertText ([\d.]+)/m)?.[1]
  run.select = +editor.match(/^251 nodes, 100 selections ([\d.]+)/m)?.[1]
  run.place = +editor.match(/^251 nodes, select and place ([\d.]+)/m)?.[1]
  Object.assign(run, JSON.parse(log('profile-journey').trim().split('\n').at(-1)))
  for (const [, direction, record] of log('profile-rehearsal').matchAll(/^(\w+) \d+ nodes (\{.+\})/gm))
    for (const [key, value] of Object.entries(JSON.parse(record))) run[direction + key] = value
  for (const key of [...daily, ...journey, ...extras]) assert(Number.isFinite(run[key]) && run[key] >= 0, '缺失测量项 ' + key)
  return run
}

export function report(a, b) {
  assert(a.length && a.length === b.length)
  const all = [...daily, ...journey]
  const keys = [...all, ...extras]
  const medians = [a, b].map(runs => Object.fromEntries(keys.map(k => [k, median(runs.map(row => row[k]))])))
  const sum = (row, items) => items.reduce((total, key) => total + row[key], 0)
  const rows = Object.fromEntries(keys.map(k => [k, medians.map(row => row[k])]))
  for (const group of [daily, journey, all]) rows[group.length + '-actions'] = medians.map(row => sum(row, group))
  const ratios = a.map((row, i) => sum(row, all) / sum(b[i], all))
  // Keep byte counts separate from elapsed time. Historical runs have no resource data.
  const startup = {}
  for (const key of resources) {
    if ([...a, ...b].every(run => Number.isFinite(run[key])))
      startup[key] = [a, b].map(runs => median(runs.map(row => row[key])))
  }
  return { rows, ratios, pairedMedian: median(ratios), startup }
}

async function compare(before, after, rounds = '7') {
  if (!before || !after || !/^[1-9]\d?$/.test(rounds))
    throw Error('pnpm run profile:compare <旧版构建目录> <新版构建目录> [轮数 1–99]')
  const dirs = [before, after].map(path => realpathSync(path))
  assert(dirs[0] !== dirs[1], '请选择两个不同的构建目录')
  for (const path of dirs) accessSync(join(path, 'index.html'))

  const servers = []
  const measurements = [[], []]
  const output = 'performance-' + Date.now() + '.json'
  try {
    for (const outDir of dirs) {
      servers.push(await preview({
        configFile: false, base: '/mermaid_to_png/', build: { outDir },
        preview: { host: '127.0.0.1', port: 0, open: false },
      }))
    }
    const run = promisify(execFile)
    for (let round = 0; round < +rounds; round++) {
      // Alternate which build goes first. Run one isolated browser at a time.
      for (const which of round % 2 ? [1, 0] : [0, 1]) {
        const logs = {}
        const env = { ...process.env, STUDIO_URL: servers[which].resolvedUrls.local[0] }
        for (const name of ['profile', 'profile-editor', 'profile-journey', 'profile-rehearsal']) {
          console.log(round + 1, which ? '新版' : '旧版', name)
          logs[name] = (await run(process.execPath, ['scripts/' + name + '.mjs'], { env })).stdout
        }
        const data = sample(name => logs[name])
        for (const key of resources) assert(data[key] > 0, '没有采集到首屏脚本数据 ' + key)
        measurements[which].push(data)
      }
      writeFileSync(output, JSON.stringify({ measurements, ...report(...measurements) }, null, 2))
    }
    const { rows, pairedMedian, startup } = report(...measurements)
    console.table(Object.entries(rows).map(([动作, [a, b]]) => ({
      动作, '旧版 ms': a.toFixed(2), '新版 ms': b.toFixed(2), 吞吐比: (a / b).toFixed(2),
    })))
    console.table(Object.entries(startup).map(([首屏脚本, [旧版, 新版]]) => ({ 首屏脚本, 旧版, 新版 })))
    console.log('26 项逐轮吞吐比中位数', pairedMedian.toFixed(3), '原始数据', output)
  } finally {
    await Promise.all(servers.map(s => s.close()))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await compare(...process.argv.slice(2))
