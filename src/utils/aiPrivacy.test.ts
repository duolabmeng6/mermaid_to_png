import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { buildChatMessages } from './aiDiagram'
import { referenceData, restoreAnnotations } from './aiPrivacy'
import { readFlowchartNodeAnnotation, removeFlowchartNodeAnnotation, updateFlowchartNodeAnnotation, updateFlowchartNodeAnnotations } from './nodeAnnotation'
import { readMindmapNodeAnnotation, toggleMindmapBranch, updateMindmapNodeAnnotation, updateMindmapNodeAnnotations } from './editMindmapNode'

const secret = { note: '私有资料-41816', url: 'https://example.test/ref-41816' }
const flow = 'flowchart TD\r\nA[审批] --> B[完成]'
const source = updateFlowchartNodeAnnotation(flow, 'A', secret)
const tree = 'mindmap\n  报销\n    主管\n      审批\n        凭证\n    客服'
const noted = updateMindmapNodeAnnotation(tree, 3, secret)!
const folded = toggleMindmapBranch(toggleMindmapBranch(noted, 2)!, 1)!

describe('AI 引用范围与本地资料', () => {
  for (const input of [source, noted, folded]) {
    it('编辑、追问、重试都过滤节点资料和折叠编码', () => {
      const data = referenceData(input)
      expect(data.notes).toHaveLength(1)
      for (const kind of ['editor', 'previous', 'repair'] as const) {
        const reference = { kind, source: input }
        const history = [{ prompt: '上次问题', result: { text: source, source: input } }]
        const messages = JSON.stringify(buildChatMessages('改图', reference, history))
        expect(messages).not.toMatch(/41816|mermaid-image-studio:(?:flow-note|node-note|fold)/)
        expect(messages).toContain(input === source ? '完成' : '凭证')
        const allowed = JSON.stringify(buildChatMessages('改图', reference, [], true))
        expect(allowed.includes(secret.note)).toBe(kind === 'editor')
        expect(allowed.includes(secret.url)).toBe(kind === 'editor')
        expect(allowed).not.toContain('mermaid-image-studio:')
      }
    })
  }
  it('损坏的资料和无法展开的子树都不会直接进入请求', () => {
    const malformed = 'flowchart LR\nA --> B\n %% mermaid-image-studio:flow-note:v2 invalid-data'
    expect(referenceData(malformed).source).not.toContain('invalid-data')
    expect(() => referenceData('mindmap\n  root\n  %% mermaid-image-studio:fold:v1 bad')).toThrow('折叠')
  })
  it('本机按流程图 ID、脑图唯一标签恢复资料，拒绝模型伪造的备注', () => {
    const result = restoreAnnotations(source, updateFlowchartNodeAnnotation(flow + '\nB --> C', 'B', secret))
    expect(readFlowchartNodeAnnotation(result.source, 'A')).toEqual(secret)
    expect(readFlowchartNodeAnnotation(result.source, 'B')).toBeNull()
    expect(restoreAnnotations(source, 'flowchart LR\nZ --> X').kept).toBe(0)
    const restored = restoreAnnotations(folded, tree.replace('主管', '订单\n    主管'))
    expect(restored.kept).toBe(1)
    expect(readMindmapNodeAnnotation(restored.source, 4)).toEqual(secret)
    expect(restoreAnnotations(noted, tree + '\n    凭证').kept).toBe(0)
  })
  it('流程图跨平台批量恢复等同逐项写回，删去的节点不回填，重复编号按最后一条资料处理', () => {
    fc.assert(fc.property(fc.uniqueArray(fc.integer({ min: 1, max: 1000 }), { minLength: 1, maxLength: 14 }),
      fc.constantFrom('\r', '\n', '\r\n'), fc.boolean(), (numbers, eol, trailing) => {
        const ids = numbers.map(i => 'N_' + i)
        const inputs = ids.map((id, i) => [id, { note: '审核' + i + ' 📝', url: i % 2 ? secret.url : '' }] as const)
        const chart = (order: string[]) => ['flowchart TD', ...order.map(id => ' A --> ' + id + '[经办人]')].join(eol)
        const local = updateFlowchartNodeAnnotations(chart(ids), new Map(inputs))
        const duplicate = updateFlowchartNodeAnnotation(chart(ids), ids[0], secret).split(eol).at(-1)!
        const kept = inputs.filter((_, i) => i % 2 === 0)
        const generated = chart(kept.map(([id]) => id).reverse()) + (trailing ? eol : '')
        let expected = generated
        for (const [id, value] of kept) expected = updateFlowchartNodeAnnotation(expected, id, id === ids[0] ? secret : value)
        expect(restoreAnnotations(local + eol + duplicate, generated)).toEqual({ source: expected, kept: kept.length, total: ids.length })
        expect(removeFlowchartNodeAnnotation(local + eol + duplicate, new Set(ids))).toBe(chart(ids))
      }), { numRuns: 50 })
  })
  it.each(['\r', '\n', '\r\n'])('脑图分支调序后，保留根节点与末行的资料，跳过两端重名和伪造资料 %j', eol => {
    const a = { note: '根节点', url: '' }
    const b = { note: '第二条', url: '' }
    const local = ['mindmap', '  报销', '    主管', '    主管', '    复核', '    付款'].join(eol)
    const original = updateMindmapNodeAnnotations(local, new Map([[1, secret], [3, secret], [4, b], [0, a]]))!
    const generated = ['mindmap', '\t报销', '\t\t复核', '\t\t主管', '\t\t复核', '\t\t付款'].join(eol)
    const unsafe = updateMindmapNodeAnnotation(generated, 2, secret)!
    const expected = updateMindmapNodeAnnotation(updateMindmapNodeAnnotation(generated, 0, a)!, 4, b)
    expect(restoreAnnotations(original, unsafe)).toEqual({ source: expected, kept: 2, total: 4 })
    expect(updateMindmapNodeAnnotations(generated, new Map([[0, a], [8, b]]))).toBeNull()
  })
  it('混合换行和尾注下的批量替换、删除和新增保留原文', () => {
    const raw = 'mindmap\r\n  审批\n    核实\r    支付\r\n    %% 说明不变'
    const empty = { note: '', url: '' }
    const saved = updateMindmapNodeAnnotation(updateMindmapNodeAnnotation(raw, 0, secret)!, 2, secret)!
    const changes = new Map([[2, empty], [1, secret], [0, { note: '申请', url: '' }]])
    let expected = saved
    for (const [i, data] of changes) expected = updateMindmapNodeAnnotation(expected, i, data)!
    expect(updateMindmapNodeAnnotations(saved, changes)).toBe(expected)
    expect(expected).toContain('%% 说明不变')
  })
})
