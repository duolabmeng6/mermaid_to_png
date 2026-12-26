import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { studio } from './studio.mjs'

const graph = 'flowchart TD\n S[提交报销] --> A[主管审批] --> B{是否通过？}\n B -->|通过| C[财务打款]\n B -->|驳回| D[补充材料] --> E[重新提交]\n E -.-> A'
const note = Buffer.from(JSON.stringify({ nodeId: 'A', note: '核对报销凭证', url:'https://no.invalid/private' })).toString('base64')
await studio(async ({ page, button, editor, load, shot }) => {
  await load(graph + '\n%% mermaid-image-studio:flow-note:v1 ' + note)
  const before = await editor.inputValue()
  const open = async () => { await button('分享与交付').click(); await button('SOP 文档').click() }
  const field = label => page.getByLabel(label, { exact:true })
  const download = async label => {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout:15000 }), button(label).click()])
    assert.ok(file.suggestedFilename().includes('SOP'))
    return readFile(await file.path())
  }
  await open()
  await field('文档标题').fill('员工报销审批')
  await field('适用范围与目的').fill('适用于员工日常报销，涵盖初次申请、驳回补正与重新提交。')
  const roles = ['申请人', '主管', '主管', '财务', '申请人', '申请人']
  const descriptions = ['填写报销单并附发票。','确认费用符合报销范围。','按审核结果选择后续操作。','转账并记录付款凭证。','按驳回意见补交材料。','更新申请后再次送审。']
  for (let i=0; i<6; i++) {
    const role = field('第 ' + (i+1) + ' 步负责人')
    if (i === 1 || i === 3) assert.equal(await role.inputValue(), roles[i])
    else await role.fill(roles[i])
    await field('第 ' + (i+1) + ' 步操作说明').fill(descriptions[i])
  }
  await button('交互 HTML').click()
  await button('SOP 文档').click()
  const md = (await download('下载 Markdown')).toString()
  assert.match(md, /通过 → 第 4 步「财务打款」<br>驳回 → 第 5 步「补充材料」/)
  assert.match(md, /重新提交.*第 2 步「主管审批」/)
  assert.doesNotMatch(md, /核对报销凭证|no.invalid|flow-note/)
  assert.ok(descriptions.every(text => md.includes(text)))
  await field('附上节点备注').check()
  await field('在 Word 末页附上流程图').check()
  await shot('sop')
  const word = await download('下载 Word')
  const parts = unzipSync(word)
  const xml = strFromU8(parts['word/document.xml'])
  assert.equal(xml.match(/<w:tr>/g).length, 7)
  assert.match(xml,/核对报销凭证/)
  assert.doesNotMatch(xml,/no.invalid|flow-note/)
  assert.ok(descriptions.every(text => xml.includes(text)))
  assert.equal(parts['word/media/diagram.png'][0],137)
  if (process.env.SHOTS) {
    await writeFile(process.env.SHOTS+'/expense.docx',word)
    await writeFile(process.env.SHOTS+'/expense.md',md)
  }
  await button('关闭分享与交付').click()
  assert.equal(await editor.inputValue(), before)
  await open()
  assert.equal(await field('第 1 步操作说明').inputValue(),'')
  await button('关闭分享与交付').click()
  await load('flowchart TD\nA[申请] --> B[初审] --> C[退回]\nC --> B')
  await open()
  await page.locator('.sop .warnings').getByText(/循环没有出口/).waitFor()
  await button('关闭分享与交付').click()
  await load('flowchart TD\nA[讨论] <--> B[反馈]')
  await button('分享与交付').click()
  await button('下载交互 HTML').click({ trial: true })
  assert.equal(await button('SOP 文档').isEnabled(),false)
  console.log('SOP · editable owners, Markdown, Word with diagram, branch destinations, protection and closed loops OK')
})
