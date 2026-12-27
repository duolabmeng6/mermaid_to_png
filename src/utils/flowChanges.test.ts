import { expect, it } from 'vitest'
import { compareFlows, pairedFlows } from './flowChanges'

it('marks additions, deletions, shape, naming, style and condition changes on the correct side', () => {
  const a = 'flowchart TD\nA[填写] --> B[审批] -->|通过| C[打款]\nB --> D[拒绝]\nstyle A fill:#ffffff'
  const b = 'flowchart LR\nA[填写] --> B{审批} -->|同意| C[财务打款]\nB --> E[补材料]\nstyle A fill:#e0eeff'
  const { before, after, counts } = compareFlows(a, b)
  expect(Object.fromEntries(before.nodes)).toEqual({ A: 'changed', B: 'changed', C: 'changed', D: 'removed' })
  expect(Object.fromEntries(after.nodes)).toEqual({ A: 'changed', B: 'changed', C: 'changed', E: 'added' })
  expect(Object.fromEntries(before.links)).toEqual({ 1: 'changed', 2: 'removed' })
  expect(Object.fromEntries(after.links)).toEqual({ 1: 'changed', 2: 'added' })
  expect(counts).toEqual({ added: 2, removed: 2, changed: 4 })
})

it('ignores declaration order and matches identical parallel routes before pairing the modified ones', () => {
  const a = 'flowchart TD\nA -->|是| B\nA -->|特批| B\nA -->|特批| B\nB --> C'
  const b = 'flowchart TD\nB --> C\nA -->|特批| B\nA -->|同意| B\nA -->|特批| B'
  const { before, after } = compareFlows(a, b)
  expect(Object.fromEntries(before.links)).toEqual({ 0: 'changed' })
  expect(Object.fromEntries(after.links)).toEqual({ 2: 'changed' })
  const reordered = compareFlows(a, b.replace('同意', '是'))
  expect(reordered.changes).toEqual([])
  const styled = compareFlows(a, a + '\nlinkStyle 1 stroke:#ef4444')
  expect(Object.fromEntries(styled.before.links)).toEqual({ 1: 'changed' })
})

it('pairs matching Markdown blocks by unique heading and never invents a comparison across diagram types', () => {
  const block = (title: string, step: string) => '# ' + title + '\n~~~mermaid\nflowchart TD\n' + step + '\n~~~\n'
  const first = block('审批', 'A --> B')
  const second = block('退款', 'C --> D')
  const pairs = pairedFlows(first + second, second + block('审批', 'A --> E'))
  expect(pairs).toHaveLength(2)
  expect(pairs[0].after).toContain('A --> E')
  expect(pairs[1].before).toBe(pairs[1].after)
  expect(pairedFlows('flowchart TD\nA --> B', 'sequenceDiagram\nA->>B: hello')).toEqual([])
})

it('插入一个步骤，分别计入步骤和连线，定位变更前后的确切连线', () => {
  const a = 'flowchart LR\nA[审批] --> B[打款]'
  const b = 'flowchart LR\nA[审批] --> X[核验发票] --> B[打款]'
  const diff = compareFlows(a, b)
  expect(diff.steps).toEqual({ added: 1, removed: 0, changed: 0 })
  expect(diff.connections).toEqual({ added: 2, removed: 1, changed: 0 })
  expect(diff.changes.map(item => [item.before, item.after])).toEqual([
    [undefined,undefined], [0,undefined], [undefined,0], [undefined,1],
  ])
  const reversed = compareFlows(b, a)
  expect(reversed.steps).toEqual({ added: 0, removed: 1, changed: 0 })
  const parallel = compareFlows('flowchart TD\nB -->|先| D\nB -->|后| D', 'flowchart TD\nB -->|后| D\nB -->|新| D')
  expect(parallel.changes).toMatchObject([{ before: 0, after: 1, kind: 'changed' }])
})
