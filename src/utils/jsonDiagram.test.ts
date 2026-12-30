import { expect, it } from 'vitest'
import { jsonValueEdit } from './previewText'
import { jsonDiagram } from './jsonDiagram'
import { extractMermaidBlocks } from './extractMermaidBlocks'

const draw = (body: string) => jsonDiagram('json\n' + body, 'test', false)!

it('maps nested JSON and duplicate keys to their original rows without rounding numbers', () => {
  const svg = draw('{\n "a": [\n  {"id": 9007199254740993},\n  {"id": false}\n ],\n "a": []\n}')
  expect(svg).toContain('9007199254740993')
  expect(svg).toContain('[0 项]')
  expect(svg).toContain('data-json-line="4"')
  expect(svg).toContain('data-json-line="7"')
  expect(svg).toContain('false')
})
it('keeps user text inert and supports arrays in Markdown', () => {
  const [block] = extractMermaidBlocks('# 示例\n~~~mermaid\njson\n[{"<script>":"a&b"},null]\n~~~')
  const svg = jsonDiagram(block.code, 'test', true)!
  expect(svg).toContain('&lt;script&gt;')
  expect(svg).toContain('a&amp;b')
  expect(svg).not.toContain('<script>')
  expect(svg).toContain('null')
})
it('rejects invalid and excessively deep input without changing ordinary diagrams', () => {
  expect(() => draw('[1,]')).toThrow('JSON 格式错误')
  expect(() => draw('['.repeat(40) + ']'.repeat(40))).toThrow('嵌套')
  expect(jsonDiagram('graph LR\njson --> B', 'test', false)).toBeUndefined()
})

it('edits the selected scalar without reformatting siblings or changing types', () => {
  const input = 'JSON \r\n{\r\n  "🧾": [480, 480, true, false, null], "a": "a", "a": "a\\tb"\r\n}'
  const svg = jsonDiagram(input, 'case', false)!
  const edits = Array.from(svg.matchAll(/data-json-value="([^"]+)"/g), ([, range]) => jsonValueEdit(input, range))
  expect(edits.map(e => e?.label)).toEqual(['480', '480', 'true', 'false', 'a', 'a\tb'])
  for (const bad of ['01', 'NaN', '"3"', '5.', '1e', '+2', '2,3', 'null', '.8']) expect(edits[1]!.apply(bad)).toBeNull()
  for (const n of ['-0', '0.5', '2.705e-5', '9007199254740993'])
    expect(edits[1]!.apply(n)).toBe(input.replace('480, 480', '480, ' + n))
  expect(edits[2]!.apply('否')).toBe(input.replace('true', 'false'))
  expect(edits[3]!.apply('是')).toBe(input.replace('false', 'true'))
  expect(edits[3]!.apply('1')).toBeNull()
  expect(edits[4]!.apply('')).toBe(input.replace(': "a",', ': "",'))
  expect(edits[5]!.apply(' " x\ny')).toBe(input.replace('"a\\tb"', '" \\" x\\ny"'))
})
