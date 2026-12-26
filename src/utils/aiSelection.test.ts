import { expect, it } from 'vitest'
import { applySelectionReply, branchSelection, selectionMessages } from './aiSelection'
import { flowchartStructure } from './editFlowchartNode'
import { readNodeAppearance } from './nodeAppearance'
import { updateFlowchartNodeAnnotation } from './nodeAnnotation'

const source = 'flowchart LR\nPrivateID[不发送上一步] --> A[部门审核] --> PrivateEnd[不发送结尾]\nPrivateEnd --> Z[归档]\n%% 用户的笔记\nstyle Z fill:#ffffff\nlinkStyle 2 stroke:red'
const note = { note: '内部指引', url: 'https://example.com/private' }
const local = updateFlowchartNodeAnnotation(source, 'A', note)
const commands = (...ops: object[]) => JSON.stringify({ ops })

it('sends only anonymous aliases and the selected portion, never its private annotations or neighbours', () => {
  const messages = selectionMessages(local, ['A'], '增加财务复核')
  const payload = JSON.stringify(messages)
  expect(payload).toContain('部门审核')
  expect(payload).toContain('增加财务复核')
  expect(payload).not.toMatch(/Private|不发送|归档|flow-note|内部指引|example.com|用户的笔记|style Z/i)
  expect(JSON.parse(messages[1].content)).toMatchObject({
    nodes: [{ id: 'n1', text: '部门审核' }], edges: [{ from: 'n1', to: 'out1' }],
  })
})

it('applies a multi-step branch as a single local edit without destroying other node definitions or link styles', () => {
  const result = applySelectionReply(local, ['A'], commands(
    { op: 'insert', from: 'n1', to: 'out1', id: 'x1', text: '财务复核' },
    { op: 'insert', from: 'x1', to: 'out1', id: 'x2', text: '超过一万元？', shape: 'diamond' },
    { op: 'label', from: 'x2', to: 'out1', text: '否' },
    { op: 'add', from: 'x2', id: 'x3', text: '老板审批', condition: '是' },
    { op: 'connect', from: 'x3', to: 'out1' },
    { op: 'style', id: 'x3', fill: '#FFEECC', stroke: '#991111' },
  ))
  const graph = flowchartStructure(result)
  expect(graph.partial).toBe(false)
  expect(graph.labels.get('newNode3')).toBe('老板审批')
  expect(graph.decisions.has('newNode2')).toBe(true)
  expect(graph.edges.filter(e => e.from === 'newNode2').map(e => e.label).sort()).toEqual(['否', '是'].sort())
  expect(readNodeAppearance(result, 'newNode3')?.fill?.toLowerCase()).toBe('#ffeecc')
  expect(result).toContain('PrivateID[不发送上一步] --> A[部门审核]')
  expect(result).toContain('PrivateEnd --> Z[归档]')
  expect(result).toContain('style Z fill:#ffffff')
  expect(result).toContain(local.split('flow-note:')[1].trim())
  const i = graph.edges.findIndex(e => e.from === 'PrivateEnd')
  expect(result).toContain('linkStyle ' + i + ' stroke:red')
})

it('rejects out-of-scope operations, unsafe labels, annotations lost by deletion and invalid plans atomically', () => {
  for (const op of [
    { op: 'rename', id: 'out1', text: '错误' },
    { op: 'remove', id: 'n1' },
    { op: 'connect', from: 'out1', to: 'n1' },
    { op: 'rename', id: 'Z', text: '归档2' },
    { op: 'rename', id: 'n1', text: '注入\nclick Z' },
    { op: 'style', id: 'n1', fill: 'url(https://example.com)' },
    { op: 'unknown', id: 'n1' },
  ]) expect(() => applySelectionReply(local, ['A'], commands({ op: 'rename', id: 'n1', text: '审核2' }, op))).toThrow()
  expect(() => applySelectionReply(local, ['A'], 'flowchart TD\nA --> B')).toThrow()
  expect(() => applySelectionReply(local, ['A'], commands())).toThrow()
  const isolated = updateFlowchartNodeAnnotation('flowchart TD\nA --> B --> C', 'B', note)
  expect(() => applySelectionReply(isolated, ['A', 'B', 'C'], commands({ op: 'remove', id: 'n2' }))).toThrow()
})

it('can simplify the selected interior, rename a node, and stop branch selection at a shared merge or return', () => {
  const chart = 'flowchart TD\nS --> Q{审批}\nQ -->|是| A --> B --> C --> Z\nQ -->|否| D --> Z\nD -.-> Q'
  expect(branchSelection(chart, ['A'])).toEqual(['A', 'B', 'C'])
  expect(branchSelection(chart, ['D'])).toEqual(['D'])
  const result = applySelectionReply(chart, ['A', 'B', 'C'], commands({ op: 'connect', from: 'n1', to: 'n3' },
    { op: 'remove', id: 'n2' }, { op: 'rename', id: 'n3', text: '合并核对' }))
  const graph = flowchartStructure(result)
  expect(graph.labels.has('B')).toBe(false)
  expect(graph.labels.get('C')).toBe('合并核对')
  expect(graph.edges.some(e => e.from === 'A' && e.to === 'C')).toBe(true)
  expect(result).toContain('D -.-> Q')
})

it('prevents an internal unlink from silently cutting off an unselected downstream step', () => {
  const code = 'flowchart TD\nS --> A --> B --> Z'
  expect(() => applySelectionReply(code, ['A', 'B'], commands({ op: 'unlink', from: 'n1', to: 'n2' }))).toThrow(/出口/)
})
