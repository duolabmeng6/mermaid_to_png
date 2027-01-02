import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { chartLinks, diagramRef, followLinkEdits, linkAnchor, linkTarget, resolveDiagram, validLink, type DocumentLink } from './documentLinks'
import { extractMermaidBlocks as blocks } from './extractMermaidBlocks'
import { createWorkDocument, parseLibrary, serializeWorkDocument, type WorkDocument } from './workDocuments'
import { readDiagramAppearance } from './diagramAppearance'
import { serializeLibraryFile } from './libraryFile'

function document(code: string, title = '流程') {
  return createWorkDocument({ code, settings: {
    theme:'default', layout:'source', nodeSizing:readDiagramAppearance({}), background:'theme', pngScale:3, pngPadding:32,
  } },title)
}
const block = (title: string, label: string) => (title ? '## '+title+'\n' : '')+'~~~mermaid\nflowchart LR\nA['+label+']\n~~~\n'
function associate(doc: WorkDocument, id: string, target: WorkDocument, index = 0) {
  const link: DocumentLink = {
    id:'target-link', diagram:diagramRef(blocks(doc.code),0), ...linkAnchor(doc.code,id)!,
    target:target.id, page:diagramRef(blocks(target.code),index),
  }
  doc.links = [link]
  return link
}

describe('local document associations', () => {
  it('addresses by document identity and specific Markdown block, even after moving and renaming', () => {
    const source = document('flowchart LR\nA[主管审批]')
    const target = document(block('初审','初审')+block('复审','复审'))
    const link = associate(source,'A',target,1)
    target.title = '审核要求'
    target.code = block('复审','修改内容')+block('初审','初审')
    expect(linkTarget(target,link)).toMatchObject({title:'审核要求 · 复审',index:0})
    expect(linkTarget(document(target.code,target.title),link)).toBeUndefined()
    target.code = block('初审','初审')
    expect(linkTarget(target,link)).toBeUndefined()
    expect(linkTarget(undefined,link)).toBeUndefined()
    expect(validLink({ ...link, page:{...link.page,index:-1} })).toBe(false)
  })
  it('keeps a flow node after a rename and never serializes private references into shareable files', () => {
    const source = document('flowchart LR\nA[主管审批]')
    const target = document('flowchart TD\nX[出纳]')
    const link = associate(source,'A',target)
    const revised = 'flowchart TD\nA[部门主管复核]'
    followLinkEdits(source,revised)
    source.code = revised
    const library = { version:1 as const,activeId:source.id,documents:[source,target] }
    const restored = parseLibrary(JSON.stringify(library)).documents[0]
    expect(chartLinks(restored,0,revised).get('A')).toMatchObject({id:link.id,label:'部门主管复核'})
    expect(serializeWorkDocument(restored)).not.toContain(target.id)
    expect(serializeLibraryFile(library)).not.toContain('target-link')
    expect(chartLinks(restored,0,'flowchart TD\nB[主管审批]').size).toBe(0)
  })
  it('does not resolve missing or ambiguous nodes with a different positional mind map ID', () => {
    const source = document('mindmap\n root((报销))\n  提交\n  复核')
    const target = document('flowchart LR\nB[审核]')
    associate(source,'node_2',target)
    for (const text of ['mindmap\n root((报销))\n  查验\n  提交\n  复核', 'mindmap\n root((报销))\n  查验\n  提交\n  复审']) {
      followLinkEdits(source,text)
      source.code = text
      expect([...chartLinks(source,0,text).keys()]).toEqual(['node_3'])
    }
    const duplicate = source.code+'\n  复审'
    expect(linkAnchor(duplicate,'node_3')).toBeUndefined()
    expect(chartLinks(source,0,duplicate).size).toBe(0)
    expect(chartLinks(source,0,'mindmap\n root((报销))\n  查验\n  提交\n  财务').size).toBe(0)
  })
  it('finds the same named or anonymous page when unrelated diagrams are reordered', () => {
    fc.assert(fc.property(fc.uniqueArray(fc.integer({min:0,max:1000}),{minLength:2,maxLength:18}),fc.boolean(), (numbers,named) => {
      const rows = numbers.map(n => block(named ? '流程'+n : '', '审批步骤'+n))
      const original = blocks(rows.join('')), reversed = blocks(rows.reverse().join(''))
      original.forEach((_,i) => expect(resolveDiagram(reversed,diagramRef(original,i))).toBe(original.length-1-i))
    }),{numRuns:100})
  })
  it('keeps independent anchors when several links and drafts follow the same pages', () => {
    const flow = '## 付款\n~~~mermaid\nflowchart LR\nA[经办] --> B[审批] --> C[付款]\n~~~\n'
    const tree = '## 资料\n~~~mermaid\nmindmap\n root((凭证))\n  收据\n  发票\n~~~\n'
    const source = document(tree + flow)
    const before = blocks(source.code)
    const refs = before.map((_, i) => diagramRef(before, i))
    const link = (page: number, id: string) => ({
      id, diagram: { ...refs[page] }, ...linkAnchor(before[page].code,id)!,
      target: 'sub-' + id, page: { ...refs[1 - page] },
    })
    const missing = { ...link(1,'C'), diagram: { ...refs[1], title:'已删除', signature:'-1' } }
    source.links = [link(0,'node_1'), link(1,'A'), missing, link(0,'node_2'), link(1,'B')]
    source.sopDrafts = [{ id:'sop', diagram:{ ...refs[1] }, purpose:'开票', rows:[] }]
    const next = flow.replace('审批','复核') + tree.replace('凭证','报销单')
    followLinkEdits(source,next)
    source.code = next
    const [payment, evidence] = blocks(next)
    const payments = chartLinks(source,0,payment.code), receipts = chartLinks(source,1,evidence.code)
    expect([...payments.keys()]).toEqual(['A','B'])
    expect(payments.get('B')).toMatchObject({ target:'sub-B', label:'复核', page:refs[0] })
    expect([...receipts.values()].map(l => l.target)).toEqual(['sub-node_1','sub-node_2'])
    expect(receipts.get('node_1')?.key).toContain('报销单')
    expect(source.links[2]).toEqual(missing)
    expect(source.sopDrafts[0].diagram).toEqual(diagramRef(blocks(next),0))
    expect(source.sopDrafts[0].diagram).not.toBe(payments.get('B')!.diagram)
    expect(payments.get('A')!.diagram).not.toBe(payments.get('B')!.diagram)
    const moved = next.replace('  收据\n  发票','  发票\n  收据')
    followLinkEdits(source,moved)
    source.code = moved
    expect(chartLinks(source,1,blocks(moved)[1].code).get('node_1')?.target).toBe('sub-node_2')
  })
})
