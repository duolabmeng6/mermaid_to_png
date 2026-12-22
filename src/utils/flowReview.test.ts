import { expect, it } from 'vitest'
import { isResubmission, reviewFlow } from './flowReview'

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
