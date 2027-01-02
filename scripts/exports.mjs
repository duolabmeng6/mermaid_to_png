import { pick, choices } from './picker.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import * as fc from 'fast-check'
import { captureDownload, downloadBytes, downloadFrom, studio } from './studio.mjs'

const dimensions = (bytes) => {
  const data = Buffer.from(bytes)
  assert.equal(data.toString('hex', 0, 8), '89504e470d0a1a0a')
  return [data.readUInt32BE(16), data.readUInt32BE(20)]
}
const pixels = (view, scale, pad) => view.map((n) => Math.ceil((n + pad * 2) * scale))
const fits = ([width, height]) => width <= 16384 && height <= 16384 && width * height <= 64000000
const chart = (count, dir = 'LR') =>
  'flowchart ' + dir + '\n' + Array.from({ length: count }, (_, i) => 'N' + i + '[条]').join('-->')
const block = (name, source) => '# ' + name + '\n~~~mermaid\n' + source + '\n~~~\n'
const directions = fc.constantFrom('TD', 'BT', 'LR', 'RL')
const runs = { numRuns: 6, seed: 2679, endOnFailure: true }
await studio(async ({ page, editor, button, load, ready, exportSvg, shot }) => {
  const dialog = page.locator('.png-preview-dialog[open]')
  const png = button('导出 PNG')
  const scales = page.getByLabel('PNG 清晰度', { exact: true })
  const margins = page.getByLabel('PNG 四周留白', { exact: true })
  const values = async control => (await choices(control)).map(Number)
  const view = () =>
    page
      .locator('.diagram svg')
      .first()
      .evaluate((el) => [el.viewBox.baseVal.width, el.viewBox.baseVal.height])
  const close = async () => {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }
  const set = async (scale, pad) => {
    await png.click()
    await pick(scales, String(scale))
    await pick(margins, String(pad))
    await dialog.locator('img').waitFor()
    const save = button('保存为文档设置')
    if (await save.isVisible()) await save.click()
    await dialog.getByText('已使用文档设置').waitFor()
    await close()
  }
  const link = dialog.locator('a[download]')
  // Close the first preview as soon as it opens, while the PNG is pending.
  // Native close restores focus synchronously, but queues its close event.
  assert.ok(await png.evaluate(button => new Promise(resolve => {
    const observer = new MutationObserver(() => {
      const modal = document.querySelector('.png-preview-dialog[open]')
      if (!modal) return
      observer.disconnect()
      modal.close()
      resolve(document.activeElement === button)
      button.click()
    })
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] })
    button.focus()
    button.click()
  })))
  await link.waitFor()
  const defaults = [await scales.getAttribute('value'), await margins.getAttribute('value')]
  await pick(scales, '1')
  await pick(margins, '16')
  await dialog.getByText('仅本次导出').waitFor()
  await dialog.locator('img').waitFor()
  await shot('png-local-settings')
  assert.deepEqual(dimensions(await downloadBytes(link)), pixels(await view(), 1, 16))
  await close()
  await png.click()
  assert.deepEqual([await scales.getAttribute('value'), await margins.getAttribute('value')], defaults)
  await close()
  // Changing output sizes of the same chart reuses one SVG decode. A later
  // document never inherits that image, even when it has identical dimensions.
  await load('flowchart LR\nQ[申请报销] --> R[核对票据]')
  await page.evaluate(() => {
    window.svgLoads = 0
    const create = URL.createObjectURL
    URL.createObjectURL = blob => {
      if (blob.type?.startsWith('image/svg+xml')) window.svgLoads++
      return create.call(URL, blob)
    }
    window.stopCountingSVG = () => { URL.createObjectURL = create }
  })
  await png.click()
  const original = await downloadBytes(link)
  const viewport = await view()
  for (const [name, scale, padding] of [['微信分享', 2, 16], ['打印', 4, 64], ['PPT', 3, 32]]) {
    await dialog.getByRole('button', { name, exact:true }).click()
    const data = await downloadBytes(link)
    assert.deepEqual(dimensions(data), pixels(viewport, scale, padding))
    if (name === 'PPT') assert.deepEqual(data, original)
  }
  await close()
  assert.equal(await page.evaluate(() => { window.stopCountingSVG(); return window.svgLoads }), 1)
  await load('flowchart LR\nQ[外出登记] --> R[主管审核]')
  assert.deepEqual(await view(), viewport)
  await png.click()
  const other = await downloadBytes(link)
  assert.deepEqual(dimensions(other), dimensions(original))
  assert.ok(!other.equals(original), 'different chart with the same size must render its own labels')
  // Chromium's idle encoder can stay pending for seconds during continuous
  // interaction. Hold its callback until the other preset is visible.
  const backup = await page.evaluate(() =>
    typeof Worker === 'function' && typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function' &&
    !!new OffscreenCanvas(1, 1).getContext('bitmaprenderer'))
  if (backup) {
    await page.evaluate(() => {
      const native = HTMLCanvasElement.prototype.toBlob
      HTMLCanvasElement.prototype.toBlob = function (done, ...args) {
        HTMLCanvasElement.prototype.toBlob = native
        window.slowExport = true
        native.call(this, blob => { window.releasePreview = () => done(blob) }, ...args)
      }
    })
    await dialog.getByRole('button', { name: '微信分享', exact: true }).click()
    await page.waitForFunction(() => window.slowExport)
    await link.waitFor({ timeout: 3000 })
    const share = await downloadBytes(link)
    assert.deepEqual(dimensions(share), pixels(viewport, 2, 16))
    await dialog.getByRole('button', { name: 'PPT', exact: true }).click()
    await link.waitFor()
    await page.waitForFunction(() => window.releasePreview)
    await page.evaluate(() => window.releasePreview())
    assert.deepEqual(await downloadBytes(link), other)
  }
  await close()
  for (const config of ['---\nconfig:\n  htmlLabels: true\n---', '%%{init: {"htmlLabels":true}}%%']) {
    const source = config + '\nflowchart LR\n  A["发货<br/>复核"] -->|申报| B[退回]'
    await load(source)
    const xml = (await downloadBytes(exportSvg)).toString()
    const labels = await page.evaluate(xml => {
      const svg = new DOMParser().parseFromString(xml, 'image/svg+xml')
      if (svg.querySelector('parsererror, foreignObject')) throw Error('Expected SVG text for offline export')
      return [...svg.querySelectorAll('g.node text, g.edgeLabel text')].map(el => el.textContent).sort()
    }, xml)
    assert.deepEqual(labels, ['发货复核', '申报', '退回'])
    const size = await view()
    await png.click()
    await dialog.locator('img').evaluate(img => img.decode())
    const scale = Number(await scales.getAttribute('value'))
    const pad = Number(await margins.getAttribute('value'))
    assert.deepEqual(dimensions(await downloadBytes(link)), pixels(size, scale, pad))
    await close()
    assert.equal(await editor.inputValue(), source)
  }
  console.log('Frontmatter and init directives preserve SVG text, PNG dimensions and editable source')
  let run = 0
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 55, max: 100 }), directions, async (count, dir) => {
      await load(chart(3) + '\n%% ' + run++)
      await set(4, 64)
      await load(chart(count, dir))
      const sizes = await view()
      assert.ok(!fits(pixels(sizes, 4, 64)) && fits(pixels(sizes, 1, 64)))
      await page.locator('.theme-warning').filter({ hasText: '浏览器限制' }).waitFor()
      assert.ok(await png.isEnabled())
      await png.click()
      const valid = [1, 2, 3, 4].filter((k) => fits(pixels(sizes, k, 64)))
      assert.deepEqual(await values(scales), valid)
      const scale = valid.at(-1)
      assert.equal(Number(await scales.getAttribute('value')), scale)
      assert.deepEqual(
        await values(margins),
        [0, 16, 32, 48, 64].filter((p) => fits(pixels(sizes, scale, p))),
      )
      const bytes = await downloadBytes(link)
      assert.deepEqual(dimensions(bytes), pixels(sizes, scale, 64))
      assert.match(await page.locator('.theme-warning').filter({ hasText: '浏览器限制' }).innerText(), new RegExp(scale + '× 导出'))
      if (run === 1) await shot('png-fallback')
      await close()
    }),
    runs,
  )
  await load(chart(170))
  assert.ok(!fits(pixels(await view(), 1, 0)))
  await png.click()
  await dialog.getByRole('alert').filter({ hasText: '改用 SVG' }).waitFor()
  assert.equal(await link.count(), 0)
  assert.equal(await button('复制图片').count(), 0)
  await shot('png-too-large')
  const originalSvg = (await downloadBytes(button('下载原尺寸 SVG'))).toString()
  assert.match(originalSvg, /data-id="N169"/)
  if (!await dialog.isVisible()) await png.click()
  await button('生成缩小版 PNG').click()
  const reduced = dimensions(await downloadBytes(link))
  assert.ok(fits(reduced) && reduced[0] > 16000)
  assert.ok(await dialog.locator('img').evaluate(async img => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const ctx = canvas.getContext('2d')
    // Verify both end nodes were drawn, not just a valid-size empty bitmap.
    return [0, img.naturalWidth - 64].every(x => {
      ctx.drawImage(img, x, 0, 64, img.naturalHeight, 0, 0, 64, 64)
      return new Set(new Uint32Array(ctx.getImageData(0, 0, 64, 64).data.buffer)).size > 3
    })
  }))
  await close()
  assert.match((await downloadBytes(exportSvg)).toString(), /<svg/)
  const zip = button('全部 ZIP')
  const cards = page.locator('.thumbnail-card')
  const wide = block('申请', chart(3)) + block('复核', chart(35)) + block('付款', chart(170))
  await editor.fill(wide)
  await cards.first().click()
  await ready()
  const bundle = unzipSync(await downloadBytes(zip))
  const files = ['01-申请.png', '02-复核.png', '03-付款.png']
  assert.deepEqual(Object.keys(bundle), [...files, '尺寸调整.txt'])
  const note = new TextDecoder().decode(bundle['尺寸调整.txt'])
  for (const [i, name] of files.entries()) {
    await cards.nth(i).click()
    await ready()
    await png.click()
    assert.equal(!fits(pixels(await view(), 1, 0)), i === 2)
    if (i === 2) await button('生成缩小版 PNG').click()
    const single = await downloadBytes(link)
    assert.deepEqual(Buffer.from(bundle[name]), single)
    assert.equal(note.includes(name), i > 0)
    if (i > 0) assert.ok(note.includes(dimensions(single).join(' × ')))
    await close()
  }
  assert.equal(await editor.inputValue(), wide)
  console.log('Batch fits only oversized charts, preserves order and matches the PNG dialog')
  await load(chart(2))
  await set(1, 0)
  // The same chart may be shown under fresh DOM IDs. Downloaded pixels
  // depend only on the immutable export SVG and its actual PNG settings.
  await page.evaluate(() => {
    window.encodes = 0
    window.released = new Set()
    const revoke = URL.revokeObjectURL
    URL.revokeObjectURL = url => { window.released.add(url); revoke(url) }
    const native = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
      window.encodes++
      if (window.pngFailure === 'stall') {
        window.pendingPNG++
        return
      }
      if (window.pngFailure === 'denied') return native.call(this, blob => setTimeout(() => callback(blob), 400), ...args)
      if (window.pngFailure !== 'late') return native.call(this, callback, ...args)
      const job = window.snapshot++
      window.peak = Math.max(window.peak, window.snapshot - window.finished.length)
      // Hold the first result until a later snapshot is ready.
      return native.call(this, blob => {
        const done = () => { window.finished.push(job); callback(blob) }
        if (!job && !window.finished.length) window.held = done
        else {
          done()
          window.held?.()
          window.held = undefined
        }
      }, ...args)
    }
  })
  const labels = ['甲', '乙', '甲']
  await load(labels.map((text, i) => block('相同' + i, 'flowchart TD\nA[' + text + '] --> B')).join(''))
  await page.locator('.thumbnail-svg').nth(2).waitFor()
  const saved = new Map()
  const background = page.getByLabel('图片背景', { exact: true })
  const verifyImage = async (i, transparent, repeats) => {
    await cards.nth(i).click()
    await ready()
    await pick(background, transparent ? 'transparent' : 'white')
    if (!saved.size) {
      await png.hover()
      await page.waitForFunction(() => window.encodes > 0)
      assert.equal(await dialog.count(), 0)
    } else if (i === 1 && !transparent && !saved.has(labels[i] + transparent)) {
      // An aborted press may prepare bytes but must not open or download anything.
      const before = await page.evaluate(() => window.encodes)
      const downloads = []
      const track = download => downloads.push(download)
      page.on('download', track)
      await png.dispatchEvent('pointerdown', { button: 0, isPrimary: true })
      await png.dispatchEvent('pointerleave')
      await page.waitForFunction(n => window.encodes > n, before)
      assert.equal(await dialog.count(), 0)
      page.off('download', track)
      assert.equal(downloads.length, 0)
    }
    await png.click()
    await link.waitFor()
    const previewUrl = await link.getAttribute('href')
    for (let n = 0; n < repeats; n++) {
      await dialog.evaluate(async (d) => {
        d.close()
        document.querySelector('.png-check-button').click()
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      })
      assert.equal(await link.getAttribute('href'), previewUrl)
      await dialog.locator('img').evaluate((el) => el.decode())
    }
    const bytes = await downloadBytes(link)
    const key = labels[i] + transparent
    if (saved.has(key)) assert.deepEqual(bytes, saved.get(key))
    else {
      assert.ok([...saved.values()].every((previous) => !previous.equals(bytes)))
      saved.set(key, bytes)
    }
    await close()
    assert.equal(await page.evaluate(() => window.encodes), saved.size)
  }
  await verifyImage(0, false, 1)
  // After the native close event, reopen without decoding the same PNG again.
  const image = page.locator('.png-preview-dialog img')
  const url = await image.getAttribute('src')
  await png.click()
  assert.equal(await link.getAttribute('href'), url)
  await close()
  await verifyImage(1, false, 1)
  // A switch must release the previous document's preview URL.
  assert.ok(await page.evaluate(url => window.released.has(url), url))
  await verifyImage(2, false, 1)
  const cachedZip = unzipSync(await downloadBytes(zip))
  for (const [i, label] of labels.entries())
    assert.deepEqual(Buffer.from(cachedZip['0' + (i + 1) + '-相同' + i + '.png']), saved.get(label + false))
  assert.equal(await page.evaluate(() => window.encodes), 2)
  await fc.assert(fc.asyncProperty(fc.nat(2), fc.boolean(), fc.nat(3), verifyImage), {
    seed: 91023,
    numRuns: 8,
    endOnFailure: true,
  })
  console.log('Reopened PNG, isolated DOM IDs and shared ZIP bytes OK')
  // Equal-size transparent images must not retain pixels from another entry.
  // Simultaneous requests for the same diagram must share one encoding.
  const shapes = ['圆形', '菱形', '圆形', '矩形', '宽矩形']
  const syntax = ['A((甲))', 'A{乙}', 'A((甲))', 'A[甲]', 'A[较长的内容]']
  const mixed = (prefix) => syntax.map((shape, i) =>
    block(shapes[i], 'flowchart TB\n' + shape + ' --> B[结束]\n%% ' + prefix)).join('')
  await load(mixed('单张'))
  await pick(background, 'transparent')
  const standalone = []
  for (let i = 0; i < syntax.length; i++) {
    await cards.nth(i).click()
    await ready()
    await png.click()
    standalone.push(await downloadBytes(link))
    await close()
  }
  {
    await load(mixed('按下后移开'))
    await page.locator('.thumbnail-svg').nth(4).waitFor()
    await page.locator('.thumbnail-svg').evaluateAll(images => Promise.all(images.map(image => image.decode())))
    const count = await page.evaluate(() => window.encodes)
    const downloads = []
    const track = file => downloads.push(file)
    page.on('download', track)
    await zip.dispatchEvent('pointerdown', { button: 0, isPrimary: true })
    // The first four slots have only three distinct diagrams.
    await page.waitForFunction(n => window.encodes >= n + 3, count)
    await zip.dispatchEvent('pointerleave')
    page.off('download', track)
    assert.equal(downloads.length, 0)
    assert.equal(await page.evaluate(() => window.encodes), count + 3)
    const warm = unzipSync(await downloadBytes(zip))
    assert.deepEqual(Object.values(warm).map(bytes => Buffer.from(bytes)), standalone)
    assert.equal(await page.evaluate(() => window.encodes), count + 4)
  }
  const loadForZip = async label => {
    await page.mouse.move(20, 20)
    await load(mixed(label))
    await page.locator('.thumbnail-svg').nth(4).waitFor()
    await page.locator('.thumbnail-svg').evaluateAll(images => Promise.all(images.map(image => image.decode())))
  }
  await loadForZip('键盘准备')
  const countBefore = await page.evaluate(() => window.encodes)
  await png.press('Tab')
  assert.ok(await zip.evaluate(el => document.activeElement === el))
  const expected = countBefore + new Set(syntax).size
  await page.waitForFunction(n => window.encodes >= n, expected)
  const keyboard = await captureDownload(page, () => page.keyboard.press('Enter'))
  assert.deepEqual(Object.values(unzipSync(await readFile(await keyboard.path()))).map(b => Buffer.from(b)), standalone)
  assert.equal(await page.evaluate(() => window.encodes), expected)
  await loadForZip('批量')
  const before = await page.evaluate(() => {
    window.drawnThumbnails = new Set()
    Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, value: 4 })
    const draw = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = function (source, ...rest) {
      if (source.matches?.('.thumbnail-svg')) window.drawnThumbnails.add(source.currentSrc)
      return draw.call(this, source, ...rest)
    }
    return window.encodes
  })
  const cold = unzipSync(await downloadBytes(zip))
  assert.equal(await page.evaluate(() => window.encodes) - before, new Set(syntax).size)
  assert.equal(await page.evaluate(() => window.drawnThumbnails.size), new Set(syntax).size)
  assert.deepEqual(Object.values(cold).map(bytes => Buffer.from(bytes)), standalone)
  console.log('Cold transparent batch matches standalone PNGs and coalesces duplicate diagrams')
  // Complete snapshots out of order, then block or disable workers entirely.
  // Every entry must still have the original pixels and source order.
  for (const mode of ['late', ...(backup ? ['stall'] : []), 'denied', 'unsupported']) {
    await page.evaluate(mode => {
      window.pngFailure = mode
      if (mode === 'stall') window.pendingPNG = 0
      if (mode === 'late') {
        window.savedWorker = window.Worker
        window.Worker = undefined
        window.snapshot = window.peak = 0
        window.finished = []
      } else if (mode === 'denied') {
        window.savedWorker = window.Worker
        window.denied = 0
        window.Worker = class { constructor() { window.denied++; throw new DOMException('Denied', 'SecurityError') } }
      } else if (mode === 'unsupported') window.Worker = undefined
    }, mode)
    await load(mixed(mode))
    const fallback = unzipSync(await downloadBytes(zip))
    if (mode === 'late') {
      assert.ok(await page.evaluate(() => window.finished.indexOf(0) > 0))
      assert.equal(await page.evaluate(() => window.peak), 2)
      await page.evaluate(() => { window.Worker = window.savedWorker })
    }
    if (mode === 'stall') assert.equal(await page.evaluate(() => window.pendingPNG), new Set(syntax).size)
    if (mode === 'denied' && backup) assert.ok(await page.evaluate(() => window.denied > 0))
    assert.deepEqual(Object.values(fallback).map(bytes => Buffer.from(bytes)), standalone)
  }
  await page.evaluate(() => {
    window.Worker = window.savedWorker
    window.pngFailure = ''
    Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, value: 2 })
  })
  await load(mixed('低配设备'))
  const serial = unzipSync(await downloadBytes(zip))
  assert.deepEqual(Object.values(serial).map(bytes => Buffer.from(bytes)), standalone)
  await page.evaluate(() => { delete navigator.hardwareConcurrency })
  console.log('Reordered callbacks and missing workers preserve every PNG in the batch')
  const items = fc.array(
    fc.record({ count: fc.integer({ min: 2, max: 6 }), dir: directions, bad: fc.boolean() }),
    { minLength: 3, maxLength: 7 },
  )
  await fc.assert(
    fc.asyncProperty(items, async (specs) => {
      specs[0].bad = false
      specs[1].bad = true
      const names = specs.map((_, i) => '图块' + i)
      const doc = specs
        .map(({ count, dir, bad }, i) => block(names[i], bad ? 'flowchart TD\nA[' : chart(count, dir)))
        .join('')
      await editor.fill(doc)
      await cards.first().click()
      await ready()
      const expected = new Map()
      for (const [i, { bad }] of specs.entries()) {
        if (bad) continue
        await cards.nth(i).click()
        await ready()
        expected.set('0' + (i + 1) + '-' + names[i] + '.png', pixels(await view(), 1, 0))
      }
      const result = unzipSync(await downloadBytes(zip))
      assert.deepEqual(Object.keys(result), [...expected.keys(), '导出失败.txt'])
      for (const [name, size] of expected) assert.deepEqual(dimensions(result[name]), size)
      const report = new TextDecoder().decode(result['导出失败.txt'])
      for (const [i, { bad }] of specs.entries()) assert.equal(report.includes(i + 1 + '. ' + names[i]), bad)
      assert.equal(await editor.inputValue(), doc)
    }),
    runs,
  )
  // Offscreen thumbnails can be deferred. Keyboard reachability and ZIP
  // membership must never depend on which cards have already been seen.
  await load('flowchart TD\nGallery')
  const gallery = (n, mark) =>
    Array.from({ length: n }, (_, i) => block(mark + i, 'flowchart TD\nN[' + mark + i + ']')).join('')
  await load(gallery(24, '示例'))
  await cards.nth(4).locator('img').waitFor()
  assert.equal(await cards.count(), 24)
  assert.equal(await cards.last().locator('img').count(), 0)
  // Advancing from one to two digits must not push adjacent export actions.
  await zip.evaluate(el => {
    const width = el.offsetWidth
    const seen = new Set()
    const observer = new MutationObserver(() => {
      if (!el.disabled) return
      if (el.offsetWidth !== width) seen.add('resized')
      const step = el.textContent.match(/打包\s*(\d+)\/24/)
      if (step) seen.add(Number(step[1]))
    })
    observer.observe(el, { childList: true, characterData: true, subtree: true })
    window.zipProgress = () => { observer.disconnect(); return [...seen] }
  })
  const complete = unzipSync(await downloadBytes(zip))
  assert.deepEqual(await page.evaluate(() => window.zipProgress()), Array.from({ length: 24 }, (_, i) => i + 1))
  assert.deepEqual(
    Object.keys(complete),
    Array.from({ length: 24 }, (_, i) => String(i + 1).padStart(2, '0') + '-示例' + i + '.png'),
  )
  Object.values(complete).forEach(dimensions)
  await cards.first().focus()
  for (let i = 1; i < 12; i++) {
    await page.keyboard.press('Tab')
    assert.ok(await cards.nth(i).evaluate((card) => document.activeElement === card))
  }
  await page.keyboard.press('Enter')
  await ready()
  assert.equal(await page.locator('.diagram .is-node-editable').textContent(), '示例11')
  const verifyCard = async (index, expected) => {
    const card = cards.nth(index)
    await card.scrollIntoViewIfNeeded()
    const img = card.locator('img')
    await img.waitFor()
    const text = await img.evaluate(async (el) => {
      await el.decode()
      const svg = await (await fetch(el.src)).text()
      return new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('g.node')?.textContent
    })
    assert.equal(text, expected)
  }
  await fc.assert(
    fc.asyncProperty(fc.nat(23), async (i) => verifyCard(i, '示例' + i)),
    { seed: 12233, numRuns: 12, endOnFailure: true },
  )
  await verifyCard(23, '示例23')
  assert.equal(await cards.first().locator('img').count(), 0)
  for (const n of [32, 3, 25, 9]) {
    const mark = '批次' + n + '第'
    await editor.fill(gallery(n, mark))
    await ready()
    await verifyCard(n - 1, mark + (n - 1))
    await verifyCard(0, mark + '0')
    await cards.first().click()
  }
  await shot('long-document')
  console.log('On-demand thumbnails, random scrolling, keyboard and all 24 ZIP entries OK')
  // Verify a changed editor cannot replace an already-started export batch.
  await editor.fill(block('旧甲', chart(4)) + block('旧乙', chart(8)))
  await ready()
  const file = await captureDownload(page, () => zip.evaluate((btn) => {
    btn.click()
    const editor = document.querySelector('.code-input')
    editor.value = 'flowchart TD\nU-->V'
    editor.dispatchEvent(new InputEvent('input', { bubbles: true }))
  }))
  const snapshot = unzipSync(await readFile(await file.path()))
  assert.deepEqual(Object.keys(snapshot), ['01-旧甲.png', '02-旧乙.png'])
  assert.ok(dimensions(snapshot['01-旧甲.png'])[0] < dimensions(snapshot['02-旧乙.png'])[0])
  assert.equal(await editor.inputValue(), 'flowchart TD\nU-->V')
  await editor.fill(block('重复', chart(2)).repeat(51))
  await zip.click()
  await page.getByText(/一次最多打包 50 张图/).waitFor()
  console.log(
    'PNG size fallback, actual pixel dimensions, excessive inputs, ZIP isolation, reports and batch limits OK',
  )
})

await studio(async ({ page, button, exportSvg }) => {
  const download = async control => {
    const file = await downloadFrom(control)
    assert.match(file.suggestedFilename(), /\.svg$/)
    return readFile(await file.path(), 'utf8')
  }
  const plain = await download(exportSvg)
  assert.doesNotMatch(plain, /mermaid-image-studio-document/)
  await button('修改导出文件名').click()
  const option = page.locator('dialog[open]').getByLabel('包含可编辑源码')
  assert.equal(await option.isChecked(), false)
  await option.check()
  await page.keyboard.press('Escape')
  await button('修改导出文件名').click()
  assert.equal(await option.isChecked(), false)
  await option.check()
  const editable = await download(button('下载 SVG'))
  assert.match(editable, /<metadata id="mermaid-image-studio-document">/)
  assert.equal(editable.replace(/<metadata id="mermaid-image-studio-document">[^<]*<\/metadata>/, ''), plain)
})

await studio(async ({page, button}) => {
  await button('导出 PNG').click()
  const dialog = page.locator('dialog[open]')
  const option = dialog.getByLabel('包含可编辑源码')
  const plain = await downloadBytes(dialog.locator('a[download]'))
  assert.equal(plain.includes('mermaid-image-studio-document'), false)
  await option.check()
  const data = await downloadBytes(button('下载可编辑 PNG'))
  assert.deepEqual(dimensions(data), dimensions(plain))
  assert.equal(await page.evaluate(async ([a,b]) => {
    async function decode(bytes) {
      const image = await createImageBitmap(new Blob([new Uint8Array(bytes)]))
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')
      ctx.drawImage(image,0,0)
      return ctx.getImageData(0,0,image.width,image.height).data
    }
    const [one,two] = await Promise.all([decode(a),decode(b)])
    return one.every((value,i) => value === two[i])
  }, [[...plain],[...data]]), true)
  await option.uncheck()
  assert.deepEqual(await downloadBytes(dialog.locator('a[download]')), plain)
})
