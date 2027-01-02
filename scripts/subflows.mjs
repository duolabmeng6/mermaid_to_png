import assert from 'node:assert/strict'
import { studio, reloadSaved } from './studio.mjs'
import { pick } from './picker.mjs'

const main = 'flowchart LR\nS[提交报销] --> T[整理材料] --> U[核对预算] --> A[主管审批] --> B[财务复核] --> C[打款] --> D[通知]'
const detail = 'flowchart TD\nH[主管审核] --> J[检查凭证] --> K[完成]'
const receipt = 'flowchart LR\nL[核对抬头] --> M[记录金额]'
const key = 'mermaid-image-studio:documents:v1'

await studio(async ({ page, node, editor, load, ready, button, inline, shot }) => {
  await load(main)
  await reloadSaved(page,main)
  await page.evaluate(({key,detail,receipt}) => {
    const library = JSON.parse(localStorage.getItem(key))
    const parent = library.documents[0]
    parent.title = '员工报销'
    library.documents.push({...parent,id:'detail',title:'审批规则',code:detail},
      {...parent,id:'receipt',title:'凭证查验',code:receipt})
    localStorage.setItem(key,JSON.stringify(library))
  },{key,detail,receipt})
  await page.reload()
  await ready()
  const bar = page.getByRole('navigation',{name:'子流程导航'})
  const path = bar.locator('.path button')
  const stage = page.locator('.preview-stage')
  const selected = async id => node(id).and(page.locator('.is-node-selected')).waitFor()
  const position = () => stage.evaluate(el => [el.scrollLeft,el.scrollTop,el.querySelector('.diagram svg')?.getBoundingClientRect().width])
  const link = async (id,title) => {
    await node(id).click({button:'right'})
    await page.getByRole('menuitem',{name:'子流程与关联文档'}).click()
    const dialog = page.getByRole('dialog',{name:'子流程与关联文档'})
    await dialog.getByTitle(title,{exact:true}).click()
    await button('保存关联').click()
    await dialog.waitFor({state:'hidden'})
    await selected(id)
  }
  const follow = async id => {
    await button('打开子流程').click()
    await node(id).waitFor()
    await ready()
  }
  await pick(page.getByLabel('预览缩放',{exact:true}),'1.25')
  await node('A').evaluate(el => el.scrollIntoView({inline:'center'}))
  await link('A','审批规则')
  await button('打开子流程').waitFor()
  await page.waitForFunction(() => {
    const stage = document.querySelector('.preview-stage').getBoundingClientRect()
    const b = document.querySelector('.node-quick .open-page')?.getBoundingClientRect()
    return b && b.left >= stage.left && b.right <= stage.right
  })
  const origin = await position()
  assert.ok(origin[0] > 50)
  await follow('J')
  assert.equal(await path.count(),1)
  await link('J','凭证查验')
  // Hold a Web Locks acknowledgement after the document is visible.
  const holdSwitch = target => page.evaluate(({ key, target }) => {
    const locks = navigator.locks
    const original = locks.request.bind(locks)
    window.releaseSwitch = null
    locks.request = async (...args) => {
      const result = await original(...args)
      if (JSON.parse(localStorage.getItem(key)).activeId === target) {
        locks.request = original
        await new Promise(resolve => { window.releaseSwitch = resolve })
      }
      return result
    }
  }, { key, target })
  await holdSwitch('receipt')
  await follow('L')
  await page.waitForFunction(() => window.releaseSwitch)
  assert.equal(await path.count(), 2)
  assert.ok(await button('返回上级').isDisabled())
  await page.evaluate(() => window.releaseSwitch())
  await page.waitForSelector('nav[aria-label="子流程导航"] button.back:enabled')
  await shot('trail')
  await node('M').dblclick()
  await inline.fill('核实报销金额')
  await holdSwitch('detail')
  await button('返回上级').click()
  await selected('J')
  assert.equal(await path.count(),1)
  await page.waitForFunction(() => window.releaseSwitch)
  // The selected parent is already interactive while its write is settling.
  // Reopening immediately should wait for that write and ignore double clicks.
  await button('打开子流程').click()
  await button('打开子流程').click()
  assert.equal(await editor.inputValue(), detail)
  await page.evaluate(() => window.releaseSwitch())
  await node('L').waitFor()
  await ready()
  assert.equal(await path.count(), 2)
  assert.match(await editor.inputValue(),/核实报销金额/)
  await link('L','员工报销')
  await follow('A')
  await selected('A')
  assert.equal(await bar.count(),0)
  const restored = await position()
  assert.ok(restored.every((v,i) => Math.abs(v-origin[i]) < 2), JSON.stringify({origin,restored}))
  await follow('J')
  await node('J').click()
  await follow('L')
  await path.first().click()
  await selected('A')
  assert.equal(await editor.inputValue(),main)
  assert.equal(await bar.count(),0)
  await follow('J')
  await button('结束导航').click()
  assert.equal(await bar.count(),0)
  assert.equal(await editor.inputValue(),detail)
  console.log('Subflows · three levels, save-on-return, cycle, breadcrumb shortcuts, origin selection, zoom and scroll OK')
})

await studio(async ({ page, node, button, editor, load, ready }) => {
  const md = '## 报销\n~~~mermaid\nflowchart TD\nA[主流程] --> B[明细]\n~~~\n## 报销明细\n~~~mermaid\nflowchart LR\nC[影像确认] --> D[盖章]\n~~~'
  await load(md)
  await node('B').click()
  await button('子流程与关联文档').click()
  const dialog = page.getByRole('dialog',{ name:'子流程与关联文档' })
  await dialog.getByRole('button',{ name:/本文档/ }).click()
  await button('保存关联').click()
  await dialog.waitFor({ state:'hidden' })
  await button('打开子流程').click()
  await node('D').waitFor()
  await ready()
  await button('返回上级').click()
  await node('B').and(page.locator('.is-node-selected')).waitFor()
  assert.equal(await editor.inputValue(),md)
  assert.equal(await page.getByRole('navigation',{name:'子流程导航'}).count(),0)
  console.log('Subflows · same-document Markdown page, exact anchor and no source mutation OK')
})
