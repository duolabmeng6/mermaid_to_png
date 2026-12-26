import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { studio } from './studio.mjs'

const graph = 'flowchart TD\n S[提交报销] --> A[主管审批] --> B{是否通过？}\n B -->|通过| C[财务打款]\n B -->|驳回| D[补充材料] --> E[重新提交]\n E -.-> A\n style D fill:#FFF0E2,stroke:#C66013,color:#812A18\n style C fill:#D9F7E9,stroke:#08795F'
const note = Buffer.from(JSON.stringify({nodeId:'A',note:'保密附件',url:'https://private.invalid'})).toString('base64')
await studio(async ({ page, button, editor, load, shot }) => {
  const field = name => page.getByLabel(name, {exact:true})
  const open = async source => {
    await load(source)
    await button('分享与交付').click()
    await button('PowerPoint').click()
    await field('幻灯片预览').waitFor()
  }
  const close = () => button('关闭分享与交付').click()
  const exportPpt = async (name, image = false) => {
    const [download] = await Promise.all([page.waitForEvent('download', {timeout:15000}),button('下载 PowerPoint').click()])
    assert.match(download.suggestedFilename(),/\.pptx$/)
    const bytes = await readFile(await download.path())
    const files = unzipSync(bytes)
    const content = strFromU8(files['ppt/slides/slide1.xml'])
    assert.equal(!!files['ppt/media/diagram.png'],image)
    assert.equal(content.includes('<p:pic>'),image)
    if (image) assert.equal(files['ppt/media/diagram.png'][0],137)
    assert.doesNotMatch(content,/保密附件|private\.invalid|flow-note|undefined|NaN|Infinity/)
    const ids = Array.from(content.matchAll(/<p:cNvPr id="(\d+)"/g), m => m[1])
    assert.equal(new Set(ids).size,ids.length)
    for (const [,id] of content.matchAll(/<a:(?:st|end)Cxn id="(\d+)"/g)) assert.ok(ids.includes(id))
    if (process.env.SHOTS) await writeFile(process.env.SHOTS+'/'+name+'.pptx',bytes)
    return content
  }
  const source = graph+'\n%% mermaid-image-studio:flow-note:v1 '+note
  await open(source)
  assert.equal(await field('可编辑图形').isChecked(),true)
  await field('幻灯片标题').fill('员工报销审批')
  await field('汇报要点').fill('通过 → 财务打款\n驳回 → 补充材料后重新送审')
  await button('交互 HTML').click()
  await button('PowerPoint').click()
  assert.match(await field('汇报要点').inputValue(),/补充材料/)
  await shot('presentation')
  const xml = await exportPpt('expense')
  for (const label of ['员工报销审批','通过','驳回','主管审批','重新提交','财务打款','是否通过？']) {
    assert.ok(xml.includes('<a:t>'+label+'</a:t>'))
  }
  assert.equal((xml.match(/<p:cxnSp>|<a:custGeom>/g) || []).length,6)
  assert.match(xml,/<a:stCxn/)
  assert.match(xml,/prst="diamond"/)
  assert.match(xml,/FFF0E2/)
  assert.match(xml,/val="dash"/)
  await button('仅图表').click()
  await field('可编辑图形').uncheck()
  assert.doesNotMatch(await exportPpt('picture-only',true),/员工报销审批|主管审批/)
  await close()
  assert.equal(await editor.inputValue(),source)
  await open('mindmap\n root((出差计划))\n  预订交通\n   飞机\n   火车\n  订酒店')
  await button('标题和图表').click()
  await field('幻灯片标题').fill('差旅 <预算> & 行程')
  const mind = await exportPpt('mind')
  assert.match(mind,/差旅 &lt;预算&gt; &amp; 行程/)
  assert.match(mind,/<a:t>火车<\/a:t>/)
  assert.equal((mind.match(/<p:cxnSp>|<a:custGeom>/g) || []).length,4)
  await close()
  await open('flowchart LR\n subgraph FIN[财务审核]\n A[提交] --> B[报销]\n end\nB-->|完成|C[打款]')
  const grouped = await exportPpt('grouped')
  assert.match(grouped,/<a:t>财务审核<\/a:t>/)
  await close()
  await open('sequenceDiagram\n  申请人->>主管: 提交\n  主管-->>申请人: 确认')
  assert.equal(await field('可编辑图形').count(),0)
  await field('幻灯片标题').fill('申请确认')
  assert.match(await exportPpt('sequence',true),/<a:t>申请确认<\/a:t>/)
  console.log('PPT · editable nodes, connections, conditions, freeform returns, layout, mindmap and raster fallback OK')
})
