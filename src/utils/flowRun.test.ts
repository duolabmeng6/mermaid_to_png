import { expect, it } from 'vitest'
import { flowchartStructure } from './editFlowchartNode'
import { createRun, traceRun } from './flowRun'

const plan = (body: string) => createRun(flowchartStructure('flowchart TD\n' + body))

it('traces actual steps across a resubmission loop, supports undo and refuses stale paths', () => {
  const run = plan('S[申请] --> A{审批}\nA -->|通过| B[打款]\nA -->|驳回| C[重新提交]\nC -.-> A')
  expect(run.starts).toEqual(['S'])
  expect(run.outgoing.get('A')).toEqual([1, 2])
  expect(traceRun(run, 'S', [0, 2, 3, 1])).toEqual(['S', 'A', 'C', 'A', 'B'])
  expect(traceRun(run, 'S', [0, 2, 3])).toEqual(['S', 'A', 'C', 'A'])
  expect(traceRun(run, 'S', [0, 2, 1])).toBeNull()
  expect(traceRun(run, 'UNKNOWN', [])).toBeNull()
  expect(traceRun(run, 'S', [-1])).toBeNull()
})

it('keeps parallel edges, grouped targets and entry points distinct', () => {
  const run = plan('A -->|紧急| B\nA -->|普通| B\nB --> C & D\nT --> D')
  expect(run.starts).toEqual(['A', 'T'])
  expect(run.outgoing.get('A')).toEqual([0, 1])
  expect(run.outgoing.get('B')).toEqual([2, 3])
  expect(run.edges.map(edge => edge.label)).toEqual(['紧急', '普通', '', '', ''])
  expect(traceRun(run, 'T', [4])).toEqual(['T', 'D'])
  expect(traceRun(run, 'A', [1, 2])).toEqual(['A', 'B', 'C'])
})

it('lets the user choose an entry when there is no root and never guesses a direction', () => {
  const run = plan('A --> B --> A')
  expect(run.starts).toEqual(['A', 'B'])
  expect(traceRun(run, 'A', [0, 1, 0])).toEqual(['A', 'B', 'A', 'B'])
  expect(plan('A <-->|双向| B').error).toContain('单向')
  expect(plan('A --- B').error).toContain('单向')
  expect(plan('A --> A').starts).toEqual(['A'])
  expect(plan('A[提交]').outgoing.get('A')).toEqual([])
  expect(createRun({ ...flowchartStructure('flowchart TD\nA --> B'), partial: true }).error).toBeTruthy()
})
