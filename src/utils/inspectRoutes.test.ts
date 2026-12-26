import * as fc from 'fast-check'
import { expect, it } from 'vitest'
import { flowchartStructure } from './editFlowchartNode'
import { createRun } from './flowRun'
import { inspectRoutes } from './inspectRoutes'
import { reviewFlow } from './flowReview'

const run = (body: string) => createRun(flowchartStructure('flowchart TD\n' + body))

it('reports unreachable steps even when the undirected structure is connected', () => {
  const route = run('A --> B --> C\nX --> Y --> X\nY --> C')
  expect(inspectRoutes(route).unreachable).toEqual(['X', 'Y'])
  expect(inspectRoutes(route).traps).toEqual([])
  const entries = run('A --> C\nB --> C')
  expect(inspectRoutes(entries).unreachable).toEqual([])
  expect(inspectRoutes(entries, 'A').unreachable).toEqual(['B'])
})

it('reports each closed cycle only once and accepts a rejection loop with a possible exit', () => {
  const route = run('A --> B --> C --> B\nA --> D --> D\nF --> E --> F\nE --> C')
  const inspected = inspectRoutes(route)
  expect(inspected.traps.map(group => group.sort().join('')).sort()).toEqual(['BC', 'D'])
  const expense = run('A --> B -->|通过| C\nB -->|驳回| D -.-> A')
  expect(inspectRoutes(expense).traps).toEqual([])
  expect(inspectRoutes(run('A --> B --> A')).unreachable).toEqual([])
  expect(inspectRoutes(run('A <--> B')).traps).toEqual([])
})

it('links warnings to a real node without treating valid end steps as loops', () => {
  const code = 'flowchart TD\nA[开始] --> Z[结束]\nX[核实] --> Y[重试] --> X\nY --> Z\nA --> L[排队] --> L'
  const issues = reviewFlow(code, new Set(['A', 'Z', 'X', 'Y', 'L']), 6)
  expect(issues.find(item => item.message.includes('无法从起点'))?.id).toBe('X')
  expect(issues.filter(item => item.message.includes('没有出口')).map(item => item.id)).toEqual(['L'])
})

it('processes long tails and loops without recursion', () => {
  const n = 4900
  const route = run(Array.from({ length: n }, (_, i) => 'n' + i + ' --> n' + ((i + 1) % n)).join('\n'))
  expect(inspectRoutes(route).traps[0].length).toBe(n)
})

it('agrees with exhaustive reachability for random directed graphs, including self edges', () => {
  fc.assert(fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 7 }), fc.integer({ min: 0, max: 7 })), { maxLength: 25 }), pairs => {
    const route = run(Array.from({ length: 8 }, (_, i) => 'N' + i).concat(pairs.map(([a, b]) => 'N' + a + ' --> N' + b)).join('\n'))
    const reach = Array.from({ length: 8 }, (_, a) => Array.from({ length: 8 }, (_, b) => a === b))
    for (const [a, b] of pairs) reach[a][b] = true
    for (let k = 0; k < 8; k++) for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      reach[i][j] ||= reach[i][k] && reach[k][j]
    }
    const result = inspectRoutes(route, 'N0')
    const trapped = new Set(result.traps.flat())
    for (let i = 0; i < 8; i++) {
      expect(result.unreachable.includes('N' + i)).toBe(!reach[0][i])
      expect(trapped.has('N' + i)).toBe(pairs.some(([a]) => i === a) && reach[i].every((found, j) => !found || reach[j][i]))
    }
  }), { numRuns: 150 })
})
