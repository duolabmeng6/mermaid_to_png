import { launch } from '../launch.mjs'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const cases = JSON.parse(await readFile('scripts/layout-lab/f4.json','utf8'))
const out = process.argv[2] || '/tmp/layout-results'
await mkdir(out, {recursive:true})
const browser = await launch()
const viewport = {width:1440,height:900}
const results = {browser:browser.version(), viewport, cold:{}, warm:{}, offline:{}}
const save = () => writeFile(out+'/timing.json', JSON.stringify(results,null,2))
const trial = (page, engine, i) => page.evaluate(async ([engine,code]) => {
  const start = performance.now()
  const svg = await window.layoutTrial(engine, code)
  window.lastSvg = svg
  return +(performance.now() - start).toFixed(2)
},[engine,cases[i]])
async function open(name) {
  const page = await browser.newPage({viewport})
  const requests = []
  page.on('request',r=>requests.push(r.url()))
  const offline = name === 'offline'
  await page.goto(offline ? 'http://127.0.0.1:4320/mermaid-studio.html'
    : 'http://127.0.0.1:4319/'+(name === 'base' ? 'base' : 'lab')+'.html')
  await page.waitForFunction(()=>typeof window.layoutTrial === 'function')
  if (offline) await page.context().setOffline(true)
  else assert.ok(!requests.some(url=>/elk/i.test(new URL(url).pathname)))
  return page
}
try {
  const offline = await open('offline')
  for (const engine of ['dagre','elk']) {
    results.offline[engine] = []
    for (let i=0;i<5;i++) results.offline[engine].push(await trial(offline,engine,i))
  }
  await offline.close()
  console.log('offline OK')
  await save()
  for (const name of ['base','dagre','elk']) {
    const page = await open(name)
    results.warm[name] = []
    for (let i=0;i<5;i++) {
      for(let n=0;n<2;n++) await trial(page,name,i)
      const ms = []
      for(let n=0;n<7;n++) ms.push(await trial(page,name,i))
      results.warm[name].push(ms)
      if (name !== 'base') await writeFile(out+'/'+name+i+'.svg',await page.evaluate(()=>window.lastSvg))
      console.log(name,i,ms.toSorted((a,b)=>a-b)[3])
      await save()
    }
    await page.close()
  }
  for (const engine of ['dagre','elk']) {
    results.cold[engine] = []
    for (let i=0;i<5;i++) {
      const ms = []
      for(let n=0;n<3;n++) {
        const page = await open(engine)
        ms.push(await trial(page,engine,i))
        await page.close()
      }
      results.cold[engine].push(ms)
      console.log('cold',engine,i,ms)
      await save()
    }
  }
} finally {await browser.close()}
