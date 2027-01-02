import { expect, it } from 'vitest'
import { plainDiagram } from './plainDiagram'

it.each(['提交→复核', '提交-->复核', '提交 => 复核', '提交\n复核', '1. 提交\n2. 复核', '一、提交\n（二）复核', '- 提交\n* 复核'])('converts %s', input => {
  expect(plainDiagram(input)?.code).toBe('flowchart TD\n  N0["提交"] --> N1["复核"]')
})
it.each(['yaml', 'yaml-beta'])('does not convert a %s list to an outline', header => {
  expect(plainDiagram(header + '\n附件:\n  - 行程单\n  - 发票')).toBeUndefined()
})

it('keeps outline levels and rejects diagram source', () => {
  expect(plainDiagram('计划\n  - 周末\n    - 买菜')?.code).toContain('\n      N2[买菜]')
  expect(plainDiagram('一、提交\n  - 附件\n二、复核')?.code).toContain('root((中心主题))')
  expect(plainDiagram('flowchart TD\nA --> B')).toBeUndefined()
  expect(plainDiagram('提交 -->')).toBeUndefined()
  for (const kind of ['agentflow LR', 'usecase', 'c4-beta context', 'swimlane', 'swimlane-beta', 'treeView', 'treeView-beta', 'eventmodeling', 'ishikawa-beta', 'radar-beta', 'requirementDiagram'])
    expect(plainDiagram(kind + '\n  订单')).toBeUndefined()
})
