import { saveSample } from './save-sample.mjs'
import assert from 'node:assert/strict'
import { launch } from './launch.mjs'
import { studio } from './studio.mjs'

const browser = await launch()
try {
  const key = 'mermaid-image-studio:documents:v1'
  const context = await browser.newContext()
  await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
  const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
  const tabs = [await context.newPage(), await context.newPage()]
  for (const tab of tabs) {
    await tab.goto(process.env.STUDIO_URL || 'http://localhost:5173')
    await saveSample(tab)
    await tab.locator('.save-status').filter({ hasText: '已保存' }).waitFor()
    await tab.locator('.diagram svg').first().waitFor()
    if (tab === tabs[0]) {
      await click(tab, '分享与交付')
      await click(tab, 'SOP 文档')
      await tab.getByLabel('适用范围与目的').fill('驳回后重新提交')
      await click(tab, '关闭分享与交付')
      await tab.getByRole('dialog', { name:'分享与交付' }).waitFor({ state:'hidden' })
    }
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
  const localTab = tabs[1 - winner]
  await click(localTab, '对比版本')
  await localTab.locator('.sync-dialog[open] .versions').waitFor()
  if (process.env.SHOTS) await localTab.locator('.sync-dialog[open]').screenshot({ path: process.env.SHOTS + '/local-compare.png' })
  await click(localTab, '对比图形')
  for (const [title, code] of [['本页草稿', codes[1 - winner]], ['其他标签页', codes[winner]]]) {
    const side = localTab.locator('.sync-dialog .side[aria-label="' + title + '"]')
    await side.getByText(code.split(' ').at(-1), { exact: true }).waitFor()
  }
  await click(localTab, '保留两个版本')
  await localTab.locator('.save-status').filter({ hasText: '已保存' }).waitFor()
  const both = await read(localTab)
  assert.equal(both.documents.length, 2)
  assert.deepEqual(both.documents.map(doc => doc.code).sort(), codes.slice().sort())
  assert.equal(both.documents[1].sync, undefined)
  assert.equal(both.documents[1].sopDrafts[0].purpose, '驳回后重新提交')
  assert.equal(await localTab.locator('.code-input').inputValue(), codes[1 - winner])
  console.log('IndexedDB contention and preserve both OK')
  await context.close()

  for (const fallback of [false, true]) {
    const pair = await browser.newContext()
    if (fallback) await pair.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
    const a = await pair.newPage()
    const b = await pair.newPage()
    const url = process.env.STUDIO_URL || 'http://localhost:5173'
    const saved = tab => tab.locator('.save-status').filter({ hasText: '已保存' }).waitFor()
    const editor = tab => tab.locator('.code-input')
    await a.goto(url)
    await saveSample(a)
    await saved(a)
    await click(a, '新建文档')
    await a.locator('.action-dialog[open]').getByLabel('文档名称').fill('参考图')
    await click(a, '创建并打开')
    await a.waitForFunction(() => document.querySelector('.code-input')?.value === '')
    await b.goto(url)
    await saved(b)
    await click(b, '选择文档')
    await b.getByRole('option', { name: '我的图表', exact: true }).click()
    await b.waitForFunction(() => document.querySelector('.code-input')?.value.includes('收到需求'))
    assert.equal(await editor(a).inputValue(), '')
    assert.equal(await a.getByText(/其他标签页已修改/).count(), 0)
    if (!fallback) {
      // A renderer can still see its old localStorage snapshot when a Web Lock
      // arrives. Hold just that stale read for a short time, not the writes.
      await Promise.all([a, b].map(tab => tab.evaluate(key => {
        const before = localStorage.getItem(key)
        const get = Storage.prototype.getItem
        const set = Storage.prototype.setItem
        let until
        Storage.prototype.getItem = function (name) {
          const value = get.call(this, name)
          if (name !== key || value === before) return value
          until ??= performance.now() + 90
          return performance.now() < until ? before : value
        }
        Storage.prototype.setItem = function (name, value) {
          if (name === key) until = 0
          return set.call(this, name, value)
        }
      }, key)))
    }
    await Promise.all([editor(a).fill(codes[0]), editor(b).fill(codes[1])])
    if (fallback) {
      // Force the first tab's storage event to arrive in the second tab
      // while its save is still queued behind the IndexedDB transaction.
      await Promise.all([a, b].map(tab => tab.evaluate(() => {
        const put = IDBObjectStore.prototype.put
        IDBObjectStore.prototype.put = function (...args) {
          IDBObjectStore.prototype.put = put
          const request = put.apply(this, args)
          const deadline = performance.now() + 5000
          const hold = () => {
            if (!window.release && performance.now() < deadline) this.get(0).onsuccess = hold
          }
          hold()
          return request
        }
        window.receivedWrite = false
        window.addEventListener('storage', e => {
          if (e.key === 'mermaid-image-studio:documents:v1') window.receivedWrite = true
        })
      })))
    }
    await Promise.all([editor(a).press('Control+s'), editor(b).press('Control+s')])
    if (fallback) {
      await Promise.any([a, b].map(tab => tab.waitForFunction(() => window.receivedWrite)))
      await Promise.all([a, b].map(tab => tab.evaluate(() => { window.release = true })))
      await Promise.all([a, b].map(tab => tab.locator('.save-status').filter({ hasText: /已保存|其他标签页/ }).waitFor()))
      for (const tab of [a, b]) assert.doesNotMatch(await tab.locator('.save-status').innerText(), /其他标签页/)
    }
    await Promise.all([saved(a), saved(b)])
    // Both renderers must converge, and both edits must survive reloading.
    await Promise.all([a, b].map(tab => tab.waitForFunction(([key, codes]) => {
      const docs = JSON.parse(localStorage.getItem(key)).documents
      return codes.every(code => docs.some(d => d.code === code))
    }, [key, codes], { timeout: 6000 })))
    const list = (await read(b)).documents
    assert.equal(list.find(d => d.title === '参考图').code, codes[0])
    assert.equal(list.find(d => d.title === '我的图表').code, codes[1])
    for (const [i, tab] of [a, b].entries()) {
      await tab.reload()
      await saved(tab)
      assert.equal(await editor(tab).inputValue(), codes[i])
    }
    await click(a, '选择文档')
    await a.getByRole('option', { name: '我的图表', exact: true }).click()
    await a.waitForFunction(code => document.querySelector('.code-input')?.value === code, codes[1])
    await editor(b).fill(codes[1] + ' --> New')
    await editor(b).press('Control+s')
    await a.waitForFunction(() => document.querySelector('.code-input')?.value.endsWith('New'))
    await saved(a)
    console.log('Per-tab selection, concurrent saves to different documents and idle updates OK', fallback ? 'IndexedDB' : 'Web Locks')
    await pair.close()
  }
} finally {
  await browser.close()
}

// A metadata write may start after pointerdown. The confirmation must stay
// actionable until pointerup, while the operation itself respects the lock.
await studio(async ({ page, ready, editor, button }) => {
  await ready()
  const initial = await editor.inputValue()
  const key = 'mermaid-image-studio:documents:v1'
  const broken = 'flowchart TD\nA[申请] --> B{未完成'
  await page.evaluate(() => {
    const timer = window.setTimeout.bind(window)
    window.setTimeout = (callback, delay, ...args) => {
      if (delay !== 350) return timer(callback, delay, ...args)
      window.saveRecovery = callback
      return 0
    }
  })
  await editor.fill(broken)
  await page.locator('.stale-preview-notice').waitFor()
  await page.waitForFunction(() => !!window.saveRecovery)
  await page.waitForFunction(([key, text]) => JSON.parse(localStorage.getItem(key))?.documents[0].code === text, [key, broken])
  await button('管理文档').click()
  await button('更多操作').click()
  await button('删除本地文档').click()
  const confirm = button('移到回收站')
  await confirm.hover()
  await page.mouse.down()
  await page.evaluate(async key => {
    let release
    const gate = new Promise(resolve => { release = resolve })
    window.releaseWrite = release
    const request = navigator.locks.request.bind(navigator.locks)
    await new Promise(resolve => {
      navigator.locks.request = (name, ...args) => {
        if (name !== key) return request(name, ...args)
        resolve()
        navigator.locks.request = request
        return gate.then(() => request(name, ...args))
      }
      window.saveRecovery()
    })
  }, key)
  const disabled = await confirm.isDisabled()
  await page.mouse.up()
  await page.evaluate(() => window.releaseWrite())
  assert.equal(disabled, false, 'Recovery metadata disabled the action while the mouse was down')
  await page.locator('.action-dialog[open]').waitFor({ state: 'hidden' })
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key)
  assert.equal(saved.trash.length, 1)
  assert.equal(saved.trash[0].code, broken)
  assert.equal(saved.trash[0].recovery[0].code, initial)
  console.log('Recovery · a concurrent metadata write never swallows confirmation or loses the last good version OK')
})
