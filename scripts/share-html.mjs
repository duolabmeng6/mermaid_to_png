import { captureDownload, downloadFrom, studio } from './studio.mjs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFile, writeFile, mkdtemp, unlink, rmdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const note = '部门负责人核对金额 </script><img src="https://no.invalid/note">'
const data = Buffer.from(JSON.stringify({ nodeId: 'A', note, url: 'https://no.invalid/private' })).toString('base64')
const source = 'flowchart TD\n S[提交报销] --> A[主管审批] --> B{是否通过？}\n B -->|通过| C[财务打款]\n B -->|驳回| D[补充材料] --> E[重新提交]\n E -.-> A'
const mind = 'mindmap\n  root((出差计划))\n   预订交通\n    飞机\n    火车\n   订酒店'
await studio(async ({ page, button, load, shot, editor }) => {
  const dialog = page.getByRole('dialog', { name: '分享与交付' })
  const offline = await page.context().browser().newContext({ offline: true, viewport: { width: 1280, height: 720 } })
  const reader = await offline.newPage()
  reader.setDefaultTimeout(8500)
  const problems = []
  reader.on('pageerror', e => problems.push(e.message))
  reader.on('console', msg => { if (msg.type() === 'error') problems.push(msg.text().slice(0, 100)) })
  let html = ''
  // Firefox refuses navigation before an HTTP route handler in offline mode.
  const folder = process.env.STUDIO_BROWSER === 'firefox' ? await mkdtemp(join(tmpdir(), 'studio-viewer-')) : ''
  const local = join(folder, 'review.html')
  await offline.route('**/*', route => {
    if (route.request().url() !== 'https://offline.invalid/share.html') {
      problems.push('Unexpected external request')
      return route.abort()
    }
    return route.fulfill({ contentType: 'text/html;charset=utf-8', body: html })
  })
  const open = async () => {
    await button('分享与交付').click()
    await page.waitForFunction(() => document.querySelector('iframe')?.contentDocument?.querySelector('#graphic')?.naturalWidth > 0)
  }
  const click = label => reader.getByRole('button', { name: label, exact: true }).click()
  const download = async () => {
    const file = await downloadFrom(button('下载交互 HTML'))
    assert.match(file.suggestedFilename(), /\.html$/)
    html = await readFile(await file.path(), 'utf8')
    if (folder) {
      await writeFile(local, html)
      await reader.goto(pathToFileURL(local).href)
    } else await reader.goto('https://offline.invalid/share.html')
    await reader.locator('#graphic').evaluate(e => e.decode())
    const delivered = await reader.locator('#diagram').textContent()
    assert.equal(delivered, await page.frameLocator('iframe').locator('#diagram').textContent())
    const { svg, width, height, nodes } = JSON.parse(delivered)
    // SVG dimensions may be fractional. The decoded image reports whole pixels.
    const [w,h] = await reader.locator('#graphic').evaluate(img => [img.naturalWidth,img.naturalHeight])
    assert.ok(w && h && Math.abs(w - width) < 1 && Math.abs(h - height) < 1)
    assert.ok(nodes.every(n => [n.x,n.y,n.width,n.height].every(Number.isFinite)))
    assert.doesNotMatch(svg, /data-ast=|<metadata\b|<script\b/i)
  }
  try {
    await load(source + '\n%% 不公开的注释\n%% mermaid-image-studio:flow-note:v1 ' + data)
    await page.evaluate(() => localStorage.setItem('test-private', 'PRIVATE_SENTINEL'))
    await open()
    await shot('export-options')
    await download()
    assert.doesNotMatch(html, /部门负责人核对金额|no\.invalid|PRIVATE_SENTINEL|不公开的注释|flow-note:v1/)
    assert.ok(!html.includes(data))
    assert.equal(await reader.locator('#save:visible').count(), 0)
    if (process.env.SHOTS) await writeFile(process.env.SHOTS + '/rehearsal.html', html)
    await reader.locator('#query').fill('主管')
    await reader.locator('#results button').click()
    assert.equal(await reader.locator('.hot.active').getAttribute('aria-label'), '主管审批')
    const scale = await reader.locator('#percent').innerText()
    await click('放大')
    assert.notEqual(await reader.locator('#percent').innerText(), scale)
    await click('查看全图')
    await click('流程演练')
    assert.equal((await reader.locator('#walk').innerText()).match(/下一步/g)?.length, 1)
    await reader.keyboard.press('ArrowRight')
    await reader.keyboard.press('ArrowRight')
    if (process.env.SHOTS) await reader.screenshot({ path: process.env.SHOTS + '/offline-rehearsal.png' })
    await reader.setViewportSize({ width: 375, height: 667 })
    await reader.waitForFunction(() => window.innerWidth === 375)
    // Playwright will scroll a clipped button into view, unlike a first-time reader.
    const visibleChoices = await reader.locator('#choices button').evaluateAll(buttons => buttons.filter(button => {
      const box = button.getBoundingClientRect()
      const panel = button.parentElement.getBoundingClientRect()
      return box.top >= panel.top && box.bottom <= Math.min(innerHeight, panel.bottom) &&
        box.left >= panel.left && box.right <= Math.min(innerWidth, panel.right)
    }).length)
    assert.equal(visibleChoices, 2, 'both choices and destinations should fit without scrolling')
    await reader.waitForFunction(() => {
      const view = document.querySelector('#viewport').getBoundingClientRect()
      const tools = document.querySelector('#tools').getBoundingClientRect()
      const targets = document.querySelectorAll('.hot.next')
      return targets.length === 2 && [...targets].every(target => {
        const rect = target.getBoundingClientRect()
        return rect.left >= view.left && rect.right <= view.right && rect.top >= view.top && rect.bottom < tools.top
      })
    })
    await click('查看全图')
    const overview = await reader.locator('#paper').evaluate(el => el.style.transform)
    await reader.getByRole('button', { name: /驳回.*补充材料/ }).click()
    assert.equal(await reader.locator('h2').textContent(), '补充材料')
    assert.equal(await reader.locator('#paper').evaluate(el => el.style.transform), overview)
    assert.ok(await reader.locator('#choices button').evaluate(el => el === document.activeElement))
    assert.ok(await reader.locator('#paper').evaluate(el => {
      const box = el.getBoundingClientRect()
      return box.top >= el.parentElement.getBoundingClientRect().top && box.left >= 0 &&
        box.right <= innerWidth && box.bottom < document.querySelector('#tools').getBoundingClientRect().top
    }))
    if (process.env.SHOTS) await reader.screenshot({ path: process.env.SHOTS + '/retry-overview.png' })
    await click('跟随步骤')
    assert.notEqual(await reader.locator('#paper').evaluate(el => el.style.transform), overview)
    await reader.setViewportSize({ width: 1280, height: 720 })
    await reader.keyboard.press('ArrowRight')
    await reader.keyboard.press('ArrowRight')
    assert.equal(await reader.locator('h2').textContent(), '主管审批')
    await reader.keyboard.press('ArrowRight')
    await reader.keyboard.press('1')
    await reader.getByText('演练完成 · 共 8 步').waitFor()
    await click('上一步')
    assert.equal(await reader.locator('h2').textContent(), '是否通过？')
    await reader.setViewportSize({ width: 360, height: 640 })
    const currentStep = reader.locator('#current')
    assert.equal(await currentStep.innerText(), '第 7 步')
    assert.equal(await reader.locator('.primary:visible').filter({ hasText:'退出演练' }).count(), 0)
    const mobileShot = async name => {
      if (process.env.SHOTS) await reader.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
    }
    await mobileShot('retry-step-7')
    await click('退出演练')
    await reader.getByText(/上次.*第 7 步/).waitFor()
    assert.equal(await reader.locator('.hot.visited').count(), 0)
    await mobileShot('retry-paused')
    await reader.locator('#query').fill('提交报销')
    await reader.locator('#results button').first().click()
    await click('从上次继续')
    assert.equal(await currentStep.innerText(), '第 7 步')
    await click('上一步')
    assert.equal(await reader.locator('h2').textContent(), '主管审批')
    await reader.locator('#choices button.primary').click()
    await reader.setViewportSize({ width: 320, height: 568 })
    assert.equal(await currentStep.innerText(), '第 7 步')
    await mobileShot('retry-small')
    assert.ok(await reader.locator('#walk button').evaluateAll(buttons => buttons.every(el => {
      const box = el.getBoundingClientRect()
      return box.top >= 0 && box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && box.height >= 43
    })))
    await reader.getByRole('button', { name: /通过.*财务打款/ }).click()
    await reader.getByText('演练完成 · 共 8 步').waitFor()
    await reader.keyboard.press('Escape')
    await click('重新开始')
    assert.equal(await currentStep.innerText(), '第 1 步')
    await reader.keyboard.press('ArrowRight')
    await reader.keyboard.press('Control+f')
    await click('从上次继续')
    assert.equal(await currentStep.innerText(), '第 2 步')
    await click('重新演练')
    assert.equal(await currentStep.innerText(), '第 1 步')
    await click('退出演练')
    await reader.reload()
    await reader.getByRole('button', { name:'流程演练', exact:true }).waitFor()
    assert.equal(await reader.getByRole('button', { name:'从上次继续' }).count(), 0)
    await reader.setViewportSize({ width:1280, height:720 })
    await dialog.getByLabel(/包含 1 条节点备注/).check()
    await dialog.getByLabel('包含可编辑源码').check()
    const name = dialog.locator('.filename input')
    await name.fill('报销流程 · 外发版.html')
    await name.press('Tab')
    await page.frameLocator('iframe').getByRole('heading', { name: '报销流程 · 外发版' }).waitFor()
    await download()
    assert.equal(await reader.locator('h1').textContent(), '报销流程 · 外发版')
    await reader.setViewportSize({ width: 320, height: 568 })
    await reader.waitForFunction(() => innerWidth === 320 && document.documentElement.scrollWidth === innerWidth)
    await reader.setViewportSize({ width: 1280, height: 720 })
    assert.doesNotMatch(html, /no\.invalid\/private|PRIVATE_SENTINEL/)
    await reader.locator('.hot[aria-label=主管审批]').click()
    assert.equal(await reader.locator('#note').textContent(), note)
    assert.equal(await reader.locator('img').count(), 1)
    const json = await captureDownload(reader, () => click('下载可编辑文档'))
    const copy = JSON.parse(await readFile(await json.path(), 'utf8'))
    assert.equal(copy.code, source + '\n%% 不公开的注释')
    assert.equal(copy.title, '报销流程 · 外发版')
    assert.equal(json.suggestedFilename(), copy.title + '.mermaid-studio.json')
    const saved = html
    await button('返回编辑').click()
    await load(mind)
    await open()
    await download()
    await reader.locator('.hot[aria-label=预订交通]').click()
    await click('折叠下级分支')
    assert.equal(await reader.locator('.hot:visible').count(), 3)
    await reader.locator('#query').fill('飞机')
    await reader.locator('#results button').click()
    assert.equal(await reader.locator('.hot:visible').count(), 5)
    await button('返回编辑').click()
    await load('sequenceDiagram\n小明->>小红: 确认订单')
    await open()
    await download()
    await reader.locator('#query').fill('订单')
    assert.equal(await reader.locator('#results button').count(), 1)
    await button('返回编辑').click()
    await button('管理文档').click()
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'),button('导入单份文档').click()])
    await chooser.setFiles({ name: '分享.html', mimeType: 'text/html', buffer: Buffer.from(saved) })
    await page.waitForFunction(() => document.querySelector('.code-input').value.startsWith('flowchart'))
    assert.equal(await editor.inputValue(), source + '\n%% 不公开的注释')
    assert.deepEqual(problems, [])
    console.log('HTML · offline navigation, eight-step retry, safe notes, editable round-trip, folding and sequence search OK')
  } finally {
    await offline.close()
    if (folder) {
      await unlink(local).catch(() => {})
      await rmdir(folder)
    }
  }
})
