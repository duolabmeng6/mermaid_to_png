import { expect, it } from 'vitest'
import mermaid from 'mermaid'
import { symbolEdit } from './previewText'
import { drawSvg } from './mermaidEngine'

it.each(['\n', '\r\n'])('locates repeated ER fields by Mermaid syntax ranges with %j line breaks', async eol => {
  const source = [
    '---', 'title: 差旅费用', '---', 'erDiagram', '  A ||--o{ B : 申请',
    '  B["报销单"] {', '    %% 单号与员工编号', '    int id PK "单号" int id FK "员工编号"',
    '    decimal amount "合计"', '  }', '  A ||--o{ B : 复核',
  ].join(eol)
  const { svg, ranges } = await drawSvg('claims', source, {})
  const slice = (id: string) => {
    const range = ranges!.get(id)!
    return source.slice(range.start, range.end)
  }
  expect(svg).toBe((await mermaid.render('claims', source, { config: {} })).svg)
  expect(slice('a:B.id')).toBe('int id PK "单号"')
  expect(slice('a:B.id#2')).toBe('int id FK "员工编号"')
  expect(slice('a:B.amount')).toBe('decimal amount "合计"')
  expect(slice('n:B')).toMatch(/^B\["报销单"\] \{/)
  expect(slice('e:A>B#2')).toContain('复核')
})

it('only renames verified symbol tokens, preserving tags and repeated words', async () => {
  const text = '---\ntitle: 同步\n---\ngitGraph\n  commit id: "初始化"\n  branch fix\n  commit id: "同步" tag: "同步"\n  checkout main\n  commit id: "合并"\n  cherry-pick id: "同步"'
  const { ranges } = await drawSvg('rename', text, {})
  const span = ranges!.get('c:同步')!
  const edit = symbolEdit(text, span, '同步')!
  expect(edit('修复同步')).toBe(text.replaceAll('id: "同步"', 'id: "修复同步"'))
  expect(edit('合并')).toBeNull()
  expect(edit('"')).toBeNull()
  expect(symbolEdit(text, span, '合并')).toBeUndefined()
  expect(symbolEdit(' ' + text, span, '同步')).toBeUndefined()
  expect(symbolEdit(text, { ...span, symbols: [...span.symbols!, ...span.symbols!] }, '同步')).toBeUndefined()
})

it('maps the declaration after a prior reference and separate repeated messages', async () => {
  const source = 'sequenceDiagram\n  A->>B: 报销单\n  participant B as 财务\n  A->>B: 报销单'
  const { ranges } = await drawSvg('actors', source, {})
  const rows = [...ranges!.values()].map(({ start, end }) => source.slice(start, end))
  expect(rows.filter(row => row.includes('报销单') && !row.includes('\n'))).toHaveLength(2)
  expect(rows).toContain('participant B as 财务')
})
