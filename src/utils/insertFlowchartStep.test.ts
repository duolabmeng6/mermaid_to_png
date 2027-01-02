import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  deleteFlowchartEdge, deleteFlowchartNode, flowchartStructure, getFlowchartEdgeFromDomId, getFlowchartEdgeLabel,
  updateFlowchartEdgeLabel, canInsertFlowchartStep, insertionRoutes, updateEdgePaint, getFlowchartNodeLabel, insertFlowchartStep, locateFlowchartEdge } from './editFlowchartNode'

const edge = { fromNodeId: 'A', toNodeId: 'B' }
describe('在指定连线上插入步骤', () => {
  it('按源码顺序编辑命名的平行线，保留名称、动画和相邻分支的索引样式', () => {
    const source = 'flowchart TD\n A --> B\n A refund@-.->|复核| B\n refund@{ animate: true }\n B --> C\n linkStyle 1,2 stroke:red'
    const target = getFlowchartEdgeFromDomId('refund', ['A', 'B', 'C'], 'e:A>B#2')!
    expect(target).toEqual({ ...edge, occurrence: 1 })
    expect(getFlowchartEdgeFromDomId('refund', ['A', 'B', 'B'], 'e:A>B#2')).toBeNull()
    expect(getFlowchartEdgeFromDomId('refund', ['A', 'B'], 'e:A>B#0')).toBeNull()
    expect(getFlowchartEdgeLabel(source, target)).toBe('复核')
    expect(updateFlowchartEdgeLabel(source, target, '驳回')).toBe(source.replace('|复核|', '|"驳回"|'))
    expect(insertFlowchartStep(source, target, '主管审批')?.source).toBe(source
      .replace('|复核| B', '|复核| newNode1["主管审批"] -.-> B').replace('1,2 stroke', '1,2,3 stroke'))
    expect([...flowchartStructure(source).labels.keys()]).toEqual(['A', 'B', 'C'])
    expect(deleteFlowchartEdge(source, 'A', 'B', 1)).toBeNull()
    expect(deleteFlowchartNode(source, 'A')).toBeNull()
    expect(deleteFlowchartNode(source.replace('refund@{ animate: true }', 'style refund stroke:red'), 'B')).toBeNull()
    expect(deleteFlowchartEdge('flowchart TD\n A 退回@--> B', 'A', 'B')).toBe('flowchart TD\n A; B')
  })
  it('分组后的行内规则只调整受影响的位置，保持原来的缩进、分号、行尾和备注', () => {
    const source = 'flowchart TD\r\n  P & Q --> X & Y; linkStyle 0, 2 stroke:red\r\n' +
      '  A-->B; B-->C;  linkStyle 3,4,5 stroke:green  %% 财务复核\r\n  linkStyle 5 stroke:blue\r\n'
    expect(insertFlowchartStep(source, edge, '复核')?.source).toBe(source
      .replace('A-->B', 'A--> newNode1["复核"] --> B')
      .replace('3,4,5 stroke', '3,4,5,6 stroke').replace('5 stroke:blue', '6 stroke:blue'))
    const invalid = 'flowchart TD\n A --> B\n linkStyle 9 stroke:red'
    expect(canInsertFlowchartStep(invalid, edge)).toBe(false)
    expect(insertFlowchartStep(invalid, edge, '复核')).toBeNull()
  })
  it('同向边只列出可拆分的路线，保留原始序号、线型和指定形状', () => {
    const source = 'flowchart TD\nA & C --> B\nA <-->|双向| B\nA -.->|补件| B\nA --> A'
    const choices = insertionRoutes(source, 'A')
    expect(choices).toEqual([{ fromNodeId: 'A', toNodeId: 'B', occurrence: 2, parallelCount: 3, label: '补件' }])
    expect(insertFlowchartStep(source, choices[0], '还缺发票吗', 'diamond')?.source)
      .toBe(source.replace('|补件| B', '|补件| newNode1{"还缺发票吗"} -.-> B'))
    expect(insertionRoutes(source, 'C')).toEqual([])
  })
  it('条件保留在前段，连线两段继承原样式，其他路径和行尾不变', () => {
    const original = 'flowchart TD\r\n A{审核} -->|通过| B[原路退款]\r\n A -->|驳回| C --> A\r\n linkStyle 0,2 stroke:red\r\n linkStyle 1 stroke:blue'
    const result = insertFlowchartStep(original, edge, '主管复核')!
    expect(result.source).toBe(original.replace('|通过| B', '|通过| newNode1["主管复核"] --> B')
      .replace('0,2 stroke', '0,1,3 stroke').replace('1 stroke:blue', '2 stroke:blue'))
  })
  it('只拆选中的同向平行边，保留内联条件和其余链路', () => {
    const original = 'flowchart LR\n A-->|首选| B; C --> A -- 备选 --> B --> C\n linkStyle 0 stroke:blue\n linkStyle 2 stroke:red'
    const result = insertFlowchartStep(original, { ...edge, occurrence: 1, parallelCount: 2 }, '复核')!
    expect(result.source).toBe(original.replace('备选 --> B', '备选 --> newNode1["复核"] --> B')
      .replace('2 stroke', '2,3 stroke'))
  })
  it('若无法重排连线序号，先提示在源码中拆分，不先收集步骤名称', () => {
    const source = 'flowchart TD\n A --> B\n A --> 财务.补充 --> A'
    expect(canInsertFlowchartStep(source, edge)).toBe(true)
    expect(canInsertFlowchartStep(source + '\n %% linkStyle 1 stroke:blue', edge)).toBe(true)
    expect(insertFlowchartStep(source, edge, '示例 linkStyle 0')?.source).toContain('示例 linkStyle 0')
    const styled = source + '\n linkStyle 0 stroke:red'
    expect(canInsertFlowchartStep(styled, edge)).toBe(false)
    expect(insertFlowchartStep(styled, edge, '审核')).toBeNull()
  })
  it('无法拆分时定位到整组边，不改写其他节点', () => {
    const grouped = 'flowchart LR\n %% A --> B\n  subgraph 分组\n  A & C --> B & D\n end'
    expect(insertFlowchartStep(grouped, edge, '步骤')).toBeNull()
    expect(locateFlowchartEdge(grouped, edge)).toBe(4)
    expect(insertFlowchartStep('graph TD\nA <--> B', edge, '步骤')).toBeNull()
    expect(insertFlowchartStep('graph TD\nA --> B', { ...edge, parallelCount: 2 }, '步骤')).toBeNull()
  })
  it('任意同向边中插入，不重复名称，不改变样式指向', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 18 }), fc.nat(), fc.constantFrom('-->', '-.->', '==>'), (n, pos, arrow) => {
      const i = pos % n
      const rows = Array.from({ length: n }, (_, index) => ' A ' + arrow + '|分支' + index + '| B')
      const lines = ['graph LR', ' newNode1[原步骤]', ...rows, ' linkStyle ' + i + ' stroke:orange']
      const added = insertFlowchartStep(lines.join('\n'), { ...edge, occurrence: i, parallelCount: n }, '复核 "签名"')!
      expect(added.nodeId).toBe('newNode2')
      expect(getFlowchartNodeLabel(added.source, added.nodeId)).toBe('复核 "签名"')
      expect(added.source.split('\n').at(-1)).toBe(' linkStyle ' + i + ',' + (i + 1) + ' stroke:orange')
      for (let j = 0; j < n; j++) if (i !== j) expect(added.source.split('\n')[j+2]).toBe(rows[j])
    }))
  })
})

it('拆分继承工坊颜色，两段可独立恢复', () => {
  const painted = updateEdgePaint('flowchart LR\n A --> B', edge, { color: '#ff0000', width: 3 })!
  const split = insertFlowchartStep(painted, edge, '检查')!.source
  expect(split).toContain('linkStyle 0,1 stroke:#ff0000')
  expect(updateEdgePaint(split, { ...edge, toNodeId: 'newNode1' }, null)).toContain('linkStyle 1 stroke:#ff0000')
})
