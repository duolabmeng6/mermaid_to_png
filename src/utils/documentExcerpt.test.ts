import { expect, it } from 'vitest'
import { documentExcerpt } from './documentExcerpt'

const expense = 'flowchart TD\n S[提交申请] --> A[主管审批] --> B{通过吗}\n B -->|是| C[财务打款]\n B -->|否| D[补交材料] --> A\n %% model: Finance'

it('shows meaningful topics without inventing a path through sibling nodes', () => {
  expect(documentExcerpt(expense)).toBe('5 个节点 · 提交申请、主管审批、通过吗…')
  expect(documentExcerpt('mindmap\n  root((报销))\n    交通\n    餐饮')).toBe('3 个节点 · 报销、交通、餐饮')
  expect(documentExcerpt('   ')).toBe('空白文档')
})

it('keeps a source search useful for labels, comments, IDs and conditions', () => {
  expect(documentExcerpt(expense, '打款')).toBe('5 个节点 · 财务打款')
  expect(documentExcerpt(expense, 'FInAnce')).toContain('Finance')
  expect(documentExcerpt(expense, 'B -->|否|')).toContain('B -->|否|')
  expect(documentExcerpt(expense, '仅匹配标题')).toBe(documentExcerpt(expense))
  expect(documentExcerpt('说明文字')).toBe('说明文字')
})

it('describes Markdown and avoids partial counts on large or unfamiliar sources', () => {
  const block = '~~~mermaid\n' + expense + '\n~~~'
  expect(documentExcerpt('# 审批\n' + block + '\n# 打款\n' + block)).toBe('2 张图 · 审批 · 打款')
  expect(documentExcerpt(expense + '\n ???')).toBe('流程图')
  const large = expense + '\n%% ' + 'x'.repeat(50000) + 'end-tag'
  expect(documentExcerpt(large)).toBe('流程图')
  expect(documentExcerpt(large, 'end-tag')).toContain('end-tag')
})
