import { describe, expect, it } from 'vitest'
import { compareDiagrams, prepareProposal } from './aiComparison'
import { readNodeAppearance, updateNodeAppearance } from './nodeAppearance'
import { readFlowchartNodeAnnotation, updateFlowchartNodeAnnotation } from './nodeAnnotation'
import { updateMindmapNodeAnnotation } from './editMindmapNode'

const flow = 'flowchart TD\nA[申请] --> B{审核}\nB -->|通过| C[放款]\nB -->|驳回| A'
const style = { fill: '#ff7766', stroke: '#062211', color: '#ffffff', strokeWidth: 3, fontSize: 20 }
const note = { note: '私人资料', url: 'https://example.test/doc' }
const annotated = updateFlowchartNodeAnnotation(updateNodeAppearance(flow, ['B', 'C'], style)!, 'B', note)
const tree = 'mindmap\n  申请\n    审核\n      客服\n    登记'
const reviewed = flow.replace('C[放款]', 'D[复核] --> C[拨款]')

describe('AI 方案核对', () => {
  it('分开列出改名、分支与改线，同一节点改名不重复计算连线', () => {
    const { groups, partial, before } = compareDiagrams(annotated, reviewed)
    expect(partial).toBe(false)
    expect(before).not.toContain('flow-note')
    expect(groups.map(g => [g.title, g.items])).toEqual([
      ['新增节点', ['复核']], ['改名', ['放款 → 拨款']], ['修改外观', ['审核 · 外观']],
      ['新增连线', ['审核 → 复核 （通过）', '复核 → 拨款']], ['移除连线', ['审核 → 放款 （通过）']],
    ])
  })
  it('按出现次数核对平行边与组合连线，不把标签里的箭头当节点', () => {
    const graph = 'flowchart TD\nA["文字 --> H"] & B --> C & D\nA --> C'
    expect(compareDiagrams(graph, graph.slice(0, -8)).groups).toEqual([
      { title: '移除连线', items: ['文字 --> H → C'], kind: 'removed' },
    ])
  })
  it('同一对节点改条件和外观时，图中标注和明细各记一次修改', () => {
    const source = 'flowchart LR\nA -->|驳回| B\nA -->|通过| B\nB --> C'
    const { analysis, groups } = compareDiagrams(source, source.replace('驳回', '重提') + '\nlinkStyle 2 stroke:#eee')
    expect(analysis?.connections).toEqual({ added:0, removed:0, changed:2 })
    expect(groups).toEqual([{title:'修改连线', kind:'changed', items:['A → B （驳回） 改为 A → B （重提）','B → C · 外观']}])
  })
  it('脑图同名节点不冒认，能列出移动分支前后的连线', () => {
    const moved = 'mindmap\n  申请\n    审核\n    登记\n      客服'
    expect(compareDiagrams(tree, moved).groups.map(g => g.items)).toEqual([['登记 → 客服'], ['审核 → 客服']])
    const duplicate = moved + '\n    客服'
    expect(compareDiagrams(tree, duplicate).partial).toBe(true)
    expect(prepareProposal(updateMindmapNodeAnnotation(tree, 2, note)!, duplicate, false).loss).toBe(true)
  })
  it('其他图型降级到源码对比', () => {
    const { partial, groups } = compareDiagrams('sequenceDiagram\n A->>B:申请', 'sequenceDiagram\n B->>C:审核')
    expect(partial).toBe(true)
    expect(groups.map(g => g.title)).toEqual(['新增源码', '移除源码'])
  })
  it('保留可匹配的样式与备注，不把原图信息搬到从头绘制的同名节点', () => {
    const kept = prepareProposal(annotated, reviewed, false)
    expect(kept).toMatchObject({ styles: 2, styleCount: 2, total: 1, kept: 1, loss: false })
    expect(readNodeAppearance(kept.source, 'C')).toEqual(style)
    expect(readFlowchartNodeAnnotation(kept.source, 'B')).toEqual(note)
    expect(prepareProposal(annotated, reviewed, true)).toMatchObject({
      styles: 0, styleCount: 2, total: 1, kept: 0, loss: true, source: reviewed,
    })
  })
  it('续改匹配同名节点时保留工具栏修改的单项颜色', () => {
    const original = updateNodeAppearance(flow, ['B', 'C'], { color: '#103050' })!
    const next = prepareProposal(original, 'flowchart TD\nA --> C', false)
    expect(next).toMatchObject({ styles: 1, styleCount: 2, loss: true })
    expect(readNodeAppearance(next.source, 'C')).toEqual({ color: '#103050' })
    expect(readNodeAppearance(next.source, 'B')).toBeNull()
    expect(prepareProposal(original, reviewed, true).source).toBe(reviewed)
  })
  it('移除节点时只保留剩余节点样式，手写链接或样式移除要提示', () => {
    const next = prepareProposal(annotated, 'flowchart TD\nA --> C', false)
    expect(next).toMatchObject({ styles: 1, styleCount: 2, kept: 0, loss: true })
    expect(readNodeAppearance(next.source, 'B')).toBeNull()
    const raw = flow + '\nstyle A fill:#eee\nclick A "https://example.test"'
    expect(prepareProposal(raw, flow, false).custom).toHaveLength(2)
    expect(prepareProposal(raw, raw, false).loss).toBe(false)
  })
})
