import { expect, it } from 'vitest'
import mermaid from 'mermaid'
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
