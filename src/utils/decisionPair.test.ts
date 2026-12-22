import { expect, it } from 'vitest'
import { insertDecisionPair } from './editFlowchartNode'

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
