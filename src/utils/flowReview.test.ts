import { expect, it } from 'vitest'
import { flowchartStructure, insertFlowchartEdge } from './editFlowchartNode'
import { branchPaths, decisionTools, isResubmission, reviewFlow, suggestedReview } from './flowReview'

it('flags a missing return without treating valid endings as errors', () => {
  const ids = new Set(['A', 'B', 'C', 'D'])
  const chart = 'flowchart TD\nA[主管审批] --> B{"通过吗？"}\nB -->|通过| C[打款]\nB -->|驳回| D[重新提交]'
  expect(reviewFlow(chart, ids, 3)).toMatchObject([{ id: 'D', connect: true }])
  expect(reviewFlow(chart + '\nD -.-> A', ids, 4)).toEqual([])
  expect(reviewFlow(chart.replace('重新提交', '驳回并结束'), ids, 3)).toEqual([])
  expect(reviewFlow(chart.replace('重新提交', '不再提交'), ids, 3)).toEqual([])
  for (const name of ['重新提交报销单', '修改后重新提交', '报销人再次提交申请', '重新送审']) {
    expect(isResubmission(name)).toBe(true)
  }
  for (const name of ['不需要重新提交', '是否重新提交？', '拒绝用户重新提交', '等待下次重新提交']) {
    expect(isResubmission(name)).toBe(false)
  }
})

it('distinguishes repeated conditions, disconnected groups, and intentionally parallel paths', () => {
  const ids = new Set(['A', 'B', 'C', 'D', 'E'])
  const source = 'flowchart LR\nA{判断} -->|通过| B\n A -->|通过| C\n D --> E'
  const issues = reviewFlow(source, ids, 3)
  expect(issues.map(i => i.id)).toEqual(['A', 'D'])
  expect(issues[0].message).toContain('重复')
  expect(issues[1].message).toContain('与主流程分开')
  expect(reviewFlow(source.replace('{判断}', '[执行]') + '\nC --> D', ids, 4)).toEqual([])
})

it('reports uncertainty when actual nodes or edges do not match the editable graph', () => {
  const ids = new Set(['A', 'B'])
  expect(reviewFlow('flowchart TD\nA --> B', ids, 2)).toMatchObject([{ id: '' }])
  expect(reviewFlow('flowchart TD\nA --> X', ids, 1)).toMatchObject([{ id: '' }])
})

it('suggests a single unambiguous upstream reviewer and creates a styled loop on request', () => {
  const source = 'flowchart TD\n A[主管审批] --> B{通过吗}\n B -->|驳回| C[补充材料] --> D[重新提交]\n B -->|通过| E[打款]\n linkStyle 3 stroke:red'
  const suggestion = (extra = '') => suggestedReview(flowchartStructure(source + extra), 'D')
  expect(suggestion()).toBe('A')
  expect(suggestion('\n  F[另一审批] --> C')).toBeUndefined()
  expect(suggestion('\n  F[主管审批]')).toBeUndefined()
  expect(suggestion('\n  D --> B')).toBeUndefined()
  expect(suggestion('\n  C --> B')).toBeUndefined()
  const after = insertFlowchartEdge(source, 'D', 'A', true)!
  expect(after).toContain('D -.-> A')
  expect(after).toContain('linkStyle 4 stroke:red')
  expect(after).toContain('linkStyle 3 stroke:#7c3aed')
  expect(insertFlowchartEdge(after, 'D', 'A', true)).toBeNull()
  expect(insertFlowchartEdge(source, 'D', 'A')).toContain('D --> A')
})

it('locates each unlabelled or repeated branch without rewriting a shared operator', () => {
  const ids = new Set(['A', 'B', 'C'])
  const source = 'flowchart TD\nA{审批} -->|通过| B[财务]\nA --> B\nA -->|通过| C[补材料]'
  const issues = reviewFlow(source, ids, 3)
  expect(issues).toMatchObject([
    { id: 'A', condition: { label: '', edge: { fromNodeId: 'A', toNodeId: 'B', occurrence: 1 } } },
    { id: 'A', condition: { label: '通过', edge: { fromNodeId: 'A', toNodeId: 'C', occurrence: 0 } } },
  ])
  expect(issues[0].message).toContain('「财务」（第 2 条）')
  expect(issues[1].message).toContain('「补材料」')
  const grouped = reviewFlow('flowchart TD\nA{审批} --> B & C', ids, 2)
  expect(grouped).toHaveLength(2)
  expect(grouped.every(issue => !issue.condition)).toBe(true)
})

it('traces both expense paths to the actual payout or return without looping past the merge', () => {
  const source = 'flowchart TD\nS[申请] --> A[主管审批] --> B{通过吗}\nB -->|是| C[付款]\nB -->|否| D[驳回] --> E[补材料] --> F[重新提交] -.-> A'
  const paths = branchPaths(flowchartStructure(source))
  expect(paths.map(p => [p.condition, ...p.steps.map(step => step.name)])).toEqual([
    ['是', '付款'], ['否', '驳回', '补材料', '重新提交', '主管审批'],
  ])
  expect(paths.every(p => !p.continues)).toBe(true)
  const fromReviewer = branchPaths(flowchartStructure(source.replace('S[申请] --> ', '')))
  expect(fromReviewer[1].steps.map(step => step.id)).toEqual(['D', 'E', 'F', 'A', 'B'])
  expect(branchPaths(flowchartStructure(source.replace('-.->', '<-->')))).toEqual([])
  const labelled = branchPaths(flowchartStructure(source.replace('D[驳回] -->', 'D[驳回] -->|可补交|')))
  expect(labelled[1]).toMatchObject({
    steps: [{ id: 'D' }], continues: true, via: { condition: '可补交', id: 'E', name: '补材料' },
  })
})

it('keeps route previews bounded at decisions, cycles and long paths', () => {
  const source = 'flowchart TD\nA{入口} -->|重试| B --> A\nA -->|处理| ' +
    Array.from({ length: 100 }, (_, i) => 'N' + i).join(' --> ')
  const [cycle, long] = branchPaths(flowchartStructure(source))
  expect(cycle.steps.map(x => x.id)).toEqual(['B', 'A'])
  expect(long.steps).toHaveLength(8)
  expect(long.continues).toBe(true)
  expect(long.via).toBeUndefined()
})

it('offers only missing outcomes and follows the actual edge, even after renaming a step', () => {
  const tools = (suffix: string) => decisionTools(flowchartStructure('flowchart TD\nA{审批}' + suffix), 'A')
  expect(tools('')).toEqual({ pair: true, shortcuts: [{ label: '通过' }, { label: '驳回' }] })
  expect(tools(' -->|是| B[财务打款]')).toEqual({
    pair: false,
    shortcuts: [{ label: '通过', target: { id: 'B', name: '财务打款', condition: '是' } }, { label: '驳回' }],
  })
  expect(tools(' -->|驳回| B[核对凭证]').shortcuts[1].target?.id).toBe('B')
  for (const [yes, no] of [['复核通过', '复核未通过'], ['批准', '不批准'], ['同意', '不同意'], ['审批同意', '审核退回'], ['YES', 'No'], ['Approved', 'Rejected']]) {
    expect(tools(' -->|' + yes + '| B\nA -->|' + no + '| C').shortcuts.map(s => s.target)).toEqual([
      { id: 'B', name: 'B', condition: yes }, { id: 'C', name: 'C', condition: no },
    ])
  }
  expect(tools(' -->|通过验证后付款| B\nA -->|是否同意| C').shortcuts).toEqual(tools('').shortcuts)
  expect(tools(' -->|不同意| B\nA -->|驳回| C').shortcuts).toEqual([{ label: '通过' }])
  for (const suffix of [' -->|复核通过| B\nA -->|同意| C', ' -->|通过| B\nA -->|是| C', ' -->|通过| B & C', ' -->|通过| A', ' <-->|通过| B']) {
    expect(tools(suffix).shortcuts).toEqual([{ label: '驳回' }])
  }
})
