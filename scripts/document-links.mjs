import assert from 'node:assert/strict'
import { reloadSaved, studio } from './studio.mjs'

const front = 'flowchart LR\nA[提交申请] --> B[主管审批] --> C[财务打款]'
const first = '## 初审\n~~~mermaid\nflowchart TD\nX[检查发票] --> Y[核对金额]\n~~~'
const second = '## 复审\n~~~mermaid\nflowchart LR\nP[复核申请] --> Q[确认额度]\n~~~'
const key = 'mermaid-image-studio:documents:v1'

await studio(async ({ page, button, load, node, editor, ready, shot, inline }) => {
  await load(front)
  await reloadSaved(page,front)
  await ready()
  const dialog = page.getByRole('dialog',{ name:/^(子流程与关联文档|管理文档关联)$/ })
  const documents = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)),key)
  const change = async library => {
    await page.evaluate(({key,library}) => {
      localStorage.setItem(key,JSON.stringify(library))
      sessionStorage.setItem(key+':selected',library.activeId)
    }, {key,library})
    await page.reload()
    await ready()
  }
  const data = await documents()
  const parent = data.documents[0]
  parent.title = '报销流程'
  data.documents.push({...parent, id:'approval-child', title:'审批细则', code:first+'\n'+second},
    {...parent,id:'other-child', title:'审批细则副本', code:'flowchart TD\nD[同名干扰]'})
  await change(data)
  await node('B').click()
  const subflow = button('子流程与关联文档')
  assert.equal(await subflow.innerText(), '子流程')
  assert.ok(await subflow.evaluate(el => parseFloat(getComputedStyle(el).fontSize) > 0))
  await shot('subflow-entry')
  await subflow.click()
  await dialog.getByRole('searchbox').fill('细则')
  await dialog.getByTitle('审批细则',{exact:true}).click()
  assert.equal(await button('保存关联').isEnabled(),false)
  await dialog.getByRole('button',{name:/复审/}).click()
  await shot('link-picker')
  await button('保存关联').click()
  await dialog.waitFor({state:'hidden'})
  await button('打开子流程').waitFor()
  await node('B').locator('[data-document-link]').waitFor()
  await shot('linked-node')
  const linked = await documents()
  const [link] = linked.documents[0].links
  assert.equal(link.target,'approval-child')
  assert.equal(link.page.index,1)
  assert.equal(await editor.inputValue(),front)
  linked.documents[1].title = '主管审批明细'
  linked.documents[1].code = second+'\n'+first
  await change(linked)
  await node('B').click()
  assert.match(await button('打开子流程').getAttribute('title'),/主管审批明细 · 复审/)
  // A user must have a way back as soon as the child appears, even if the network drops.
  const trail = /\/DocumentTrail(?:-[\w-]+\.js|\.vue)(?:\?.*)?$/
  await page.route(trail, route => route.abort())
  await node('B').locator('[data-document-link]').click()
  await node('Q').waitFor()
  assert.equal(await editor.inputValue(),linked.documents[1].code)
  assert.ok(await button('返回上级').isEnabled({ timeout: 1200 }))
  await button('返回上级').click()
  await node('B').waitFor()
  assert.equal(await editor.inputValue(), front)
  await page.unroute(trail)
  linked.activeId = parent.id
  linked.trash = linked.documents.splice(1,1)
  await change(linked)
  await node('B').click()
  await button('修复关联').click()
  await dialog.getByText(/目标已移除/).waitFor()
  await button('取消').click()
  linked.documents.push(linked.trash.pop())
  await change(linked)
  await node('B').click({button:'right'})
  await page.getByRole('menuitem',{name:'管理文档关联'}).click()
  await button('解除关联').click()
  await dialog.waitFor({state:'hidden'})
  assert.equal((await documents()).documents[0].links,undefined)
  assert.equal((await documents()).documents.length,3)
  assert.equal(await node('B').locator('[data-document-link]').count(),0)
  await load('mindmap\n root((报销))\n  初审\n  复审')
  const branch = i => page.locator('.diagram .mindmap-node[data-id="node_' + i + '"]')
  for (const [i,label] of [[1,'初审'],[2,'复审']]) {
    await branch(i).click()
    await subflow.click()
    await dialog.getByTitle('主管审批明细').click()
    await dialog.getByRole('button',{ name:new RegExp(label) }).click()
    await button('保存关联').click()
    await dialog.waitFor({state:'hidden'})
    await branch(i).locator('[data-document-link]').waitFor()
  }
  await branch(0).dblclick()
  await inline.fill('差旅报销')
  await inline.press('Enter')
  await page.waitForFunction(() => document.querySelector('.code-input').value.includes('差旅报销'))
  await ready()
  const revised = 'mindmap\n root((差旅报销))\n  提交\n  复审\n  初审'
  await load(revised)
  await reloadSaved(page,revised)
  await ready()
  assert.equal(await branch(1).locator('[data-document-link]').count(),0)
  await branch(2).locator('[data-document-link]').click()
  await node('Q').waitFor()
  await button('返回上级').click()
  await branch(3).locator('[data-document-link]').waitFor()
  await branch(3).click()
  assert.match(await button('打开子流程').getAttribute('title'),/主管审批明细 · 初审/)
  await button('打开子流程').click()
  await node('X').waitFor()
  console.log('Links · local flow/mind anchors, exact page, rename, reorder, removal, restore and unlink OK')
})
