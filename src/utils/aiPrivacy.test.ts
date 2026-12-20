import { describe, expect, it } from 'vitest'
import { buildChatMessages } from './aiDiagram'
import { referenceData, restoreAnnotations } from './aiPrivacy'
import { readFlowchartNodeAnnotation, updateFlowchartNodeAnnotation } from './nodeAnnotation'
import { readMindmapNodeAnnotation, toggleMindmapBranch, updateMindmapNodeAnnotation } from './editMindmapNode'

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
})
