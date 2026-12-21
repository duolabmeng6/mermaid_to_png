import { expect, it } from 'vitest'
import { entityTitle, fieldEdit, literalEdit } from './previewText'

it('keeps an ER table identity and all references on consecutive alias edits', () => {
  const source = 'erDiagram\n A ||--o{ B : owns\n B {\n  int id PK\n }'
  const next = entityTitle(source, 'B', 'B')!('订单')!
  expect(next).toBe(source.replace(' B {', ' B["订单"] {'))
  expect(entityTitle(next, 'B', '订单')!('历史订单')).toBe(next.replace('订单', '历史订单'))
  expect(entityTitle(source, 'A', 'A')!('客户')).toBe(source + '\n  A["客户"]')
})
it('edits just the chosen ER column and preserves formatting', () => {
  const row = '    string  string PK, FK "string"'
  expect(fieldEdit(row, 'name', 'string')!('编号')).toBe('    string  编号 PK, FK "string"')
  expect(fieldEdit(row, 'type', 'string')!('int')).toBe('    int  string PK, FK "string"')
  expect(fieldEdit(row, 'keys', 'PK,FK')!('UK')).toBe('    string  string UK "string"')
  expect(fieldEdit(row, 'comment', 'string')!('说明')).toBe('    string  string PK, FK "说明"')
  expect(fieldEdit(row, 'name', 'string')!('two words')).toBeNull()
  expect(fieldEdit(row, 'keys', 'PK,FK')!('unknown')).toBeNull()
  expect(fieldEdit(row, 'name', 'id')).toBeUndefined()
})
it('edits display labels without replacing references or structural syntax', () => {
  expect(literalEdit(' actor A', 'A', 'sequenceDiagram')!('会员')).toBe(' actor A as 会员')
  expect(literalEdit(' A->>B: 登录', '登录', 'sequenceDiagram')!('注册')).toBe(' A->>B: 注册')
  expect(literalEdit(' A->>B: 登录', 'B', 'sequenceDiagram')).toBeUndefined()
  expect(literalEdit(' 2025 : 试用 : 上线', '试用', 'timeline')!('测试')).toBe(' 2025 : 测试 : 上线')
  expect(literalEdit(' "a": "a"', 'a', 'json')).toBeUndefined()
  expect(literalEdit(' "a": "b"', 'b', 'json')!('"')).toBe(' "a": "\\""')
})
