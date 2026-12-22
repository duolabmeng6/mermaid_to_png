import { expect, it } from 'vitest'
import { insertDecisionPair, labelNewBranch } from './editFlowchartNode'

it('adds both outcomes in a single change without changing an existing route', () => {
  const source = 'flowchart TD\n  A[申请] --> B{通过吗}\n  linkStyle 0 stroke:#336699'
  const { source: next, children } = insertDecisionPair(source, 'B')!
  expect(new Set(children).size).toBe(2)
  for (const id of children) expect(next).toContain(id)
  expect(next).toContain('linkStyle 0 stroke:#336699')
  expect(next).toContain('|"是"|')
  expect(next).toContain('|"否"|')
  expect(next).toContain('#15803d')
  expect(next).toContain('#dc2626')
  expect(insertDecisionPair(next, 'B')).toBeNull()
  expect(insertDecisionPair(source, 'A')).toBeNull()
})

it('uses the same colors for individual outcomes without repainting other steps', () => {
  const source = 'flowchart TD\nA --> B{审核}\nB --> C\nlinkStyle 0 stroke:blue'
  const edge = { fromNodeId: 'B', toNodeId: 'C' }
  for (const [condition, color] of [['通过', '#15803d'], ['驳回', '#dc2626']]) {
    const after = labelNewBranch(source, edge, condition)!
    expect(after).toContain('linkStyle 0 stroke:blue')
    expect(after).toContain('linkStyle 1 stroke:' + color)
  }
  expect(labelNewBranch(source, edge, '待定')).not.toContain('linkStyle 1')
  expect(labelNewBranch(source + '\nD & E --> F', edge, '通过')).toContain('|"通过"|')
})
