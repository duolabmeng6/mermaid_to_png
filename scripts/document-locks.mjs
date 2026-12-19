import assert from 'node:assert/strict'
import { launch } from './launch.mjs'

const browser = await launch()
try {
  const key = 'mermaid-image-studio:documents:v1'
  const context = await browser.newContext()
  await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
  const tabs = [await context.newPage(), await context.newPage()]
  for (const tab of tabs) {
    await tab.goto(process.env.STUDIO_URL || 'http://localhost:5173')
    await tab.locator('.save-status').filter({ hasText: '已保存' }).waitFor()
    await tab.locator('.diagram svg').first().waitFor()
  }
  const read = tab => tab.evaluate(k => JSON.parse(localStorage.getItem(k)), key)
  const original = await read(tabs[0])
  // Hold the fallback transaction while both tabs edit the same snapshot.
  await tabs[0].evaluate(async key => {
    await new Promise((resolve, reject) => {
      const open = indexedDB.open(key)
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const store = open.result.transaction('writes', 'readwrite').objectStore('writes')
        window.release = false
        function hold() {
          store.get(0).onsuccess = () => {
            resolve()
            if (!window.release) hold()
            else open.result.close()
          }
        }
        hold()
      }
    })
  }, key)
  const codes = ['flowchart TD\nA --> First', 'flowchart TD\nA --> Second']
  await Promise.all(tabs.map(async (tab, i) => {
    await tab.locator('.code-input').fill(codes[i])
    await tab.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  }))
  assert.deepEqual(await read(tabs[0]), original)
  await tabs[0].evaluate(() => { window.release = true })
  await Promise.all(tabs.map(tab => tab.locator('.save-status').filter({ hasText: /其他标签页|已保存/ }).waitFor()))
  const statuses = await Promise.all(tabs.map(tab => tab.locator('.save-status').textContent()))
  assert.equal(statuses.filter(s => s.includes('其他标签页')).length, 1)
  const winner = statuses.findIndex(s => s.includes('已保存'))
  for (const [i, tab] of tabs.entries()) {
    assert.equal((await read(tab)).documents[0].code, codes[winner])
    assert.equal(await tab.locator('.code-input').inputValue(), codes[i])
    assert.deepEqual(await tab.evaluate(k => JSON.parse(localStorage.getItem(k + ':backup')), key), original)
  }
  console.log('IndexedDB contention OK')
} finally {
  await browser.close()
}
