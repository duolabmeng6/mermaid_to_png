import { expect, it } from 'vitest'
import { flowchartStructure } from './editFlowchartNode'
import { createRun } from './flowRun'
import { reviseScenario, scenarioStatus, validScenario, coverage, recordScenario, replayScenario, routeToBranch } from './flowScenario'
import { parseLibrary, readSettings, serializeWorkDocument } from './workDocuments'

const source = 'flowchart TD\nA --> B{审批}\nB -->|通过| C\nB -->|驳回| D\nD -.-> A'
const run = createRun(flowchartStructure(source))

it('remaps choices after reordering and rejects a changed or removed branch', () => {
  const scenario = recordScenario(run, 'A', [0, 2, 3, 0, 1], 1, '驳回后通过')
  expect(replayScenario(run, scenario)).toEqual([0, 2, 3, 0, 1])
  const remap = (code: string) => replayScenario(createRun(flowchartStructure(code)), scenario)
  expect(remap('flowchart TD\nB -->|驳回| D\nD -.-> A\nA --> B{审批}\nB -->|通过| C')).toEqual([2, 0, 1, 2, 3])
  expect(remap(source.replace('驳回', '取消'))).toBeNull()
  expect(remap(source.replace('D -.-> A', 'D -.-> B'))).toBeNull()
  expect(remap(source.replace('D -.-> A', 'D --- A'))).toBeNull()
})

it('counts individual outcomes, not nodes, and finds a finite path to each reachable missed branch', () => {
  const parallel = createRun(flowchartStructure('flowchart TD\nX --> A\nA -->|通过| B\nA -->|特批| B\nB --> A\nC --> A\nC --> B'))
  expect(coverage(parallel, [[0, 1, 3], [0, 1]])).toEqual({ total: 4, missed: [2, 4, 5] })
  expect(routeToBranch(parallel, 'X', 2)).toEqual([0, 2])
  expect(routeToBranch(parallel, 'X', 4)).toBeNull()
  expect(routeToBranch(parallel, 'C', 5)).toEqual([5])
  expect(coverage(run, [[0, 1], [0, 2]])).toEqual({ total: 2, missed: [] })
})

it('keeps scenarios in the local library only and ignores damaged entries', () => {
  const scenario = recordScenario(run, 'A', [0, 2], 0, '内部演练')
  const doc = { code: source, id: 'd', title: '报销', settings: readSettings(), updatedAt: new Date().toISOString(),
    scenarios: [scenario, null, { ...scenario, path: [1] }, { ...scenario, diagram: -1 }] }
  const library = parseLibrary(JSON.stringify({ activeId: 'd', documents: [doc], trash: [{ ...doc, id: 'e' }], version: 1 }))
  expect(library.documents[0].scenarios).toEqual([scenario])
  expect(library.trash![0].scenarios).toEqual([scenario])
  expect(serializeWorkDocument(library.documents[0])).not.toContain('内部演练')
})

it('distinguishes a planned pause from a route that no longer ends at a terminal', () => {
  const complete = recordScenario(run, 'A', [0, 1], 0, '直接通过')
  const partial = recordScenario(run, 'A', [0], 0, '到审批为止')
  const extended = createRun(flowchartStructure(source + '\nC --> X[出纳打款]'))
  expect(scenarioStatus(run, complete)).toBe('已走完')
  expect(scenarioStatus(run, partial)).toBe('中途保存')
  expect(scenarioStatus(extended, complete)).toBe('待补走')
  expect(scenarioStatus(extended, { ...complete, completed: undefined })).toBe('未到终点')
  expect(scenarioStatus(extended, { ...complete, path: ['broken'] })).toBe('已失效')
})

it('updates in place, keeps one reversible route and rejects corrupt history', () => {
  const first = recordScenario(run, 'A', [0, 2], 0, '退回')
  const second = recordScenario(run, 'A', [0, 2, 3, 0, 1], 0, '退回')
  const after = reviseScenario(first, second)
  expect(after.id).toBe(first.id)
  expect(validScenario(after)).toBe(true)
  expect(replayScenario(run, after)).toEqual([0, 2, 3, 0, 1])
  const back = reviseScenario(after, after.previous!)
  expect(replayScenario(run, back)).toEqual([0, 2])
  expect(back.previous).not.toHaveProperty('previous')
  expect(validScenario({ ...after, previous: { ...first, path: [] } })).toBe(false)
})
