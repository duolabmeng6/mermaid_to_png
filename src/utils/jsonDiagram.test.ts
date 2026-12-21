import { expect, it } from 'vitest'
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
