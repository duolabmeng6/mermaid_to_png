import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { assistantEdit, buildChatMessages, checkGeneratedSource, parseDiagramReply } from './aiDiagram'
import { extractMermaidBlocks } from './extractMermaidBlocks'
import { documentTemplates } from '../data/examples'

const marker = '\x60\x60\x60'
const flow = 'flowchart TD\nA["接单"] --> B{"库存充足？"}\nB --> C["出库"]'
const mind = 'mindmap\n  root((露营))\n    餐食\n    装备'
const fenced = (code: string, tag = 'mermaid') => [marker + tag, code, marker].join('\n')

describe('AI 对话上下文与方案', () => {
  it('只带当前图和最近对话，空白模式只发送问题及当前会话', () => {
    const history = Array.from({ length: 9 }, (_, i) => ({ prompt: 'Q' + i, reply: 'A' + i }))
    const messages = buildChatMessages('添加分支', flow, history)
    expect(messages[0].role).toBe('system')
    expect(messages.slice(1, 3)).toEqual([{ role: 'user', content: 'Q3' }, { role: 'assistant', content: 'A3' }])
    expect(messages.at(-1)?.content).toContain(fenced(flow))
    expect(messages.at(-1)?.content).toContain('添加分支')
    const blank = buildChatMessages('露营', '', [])
    expect(blank).toHaveLength(2)
    expect(blank.at(-1)).toEqual({ role: 'user', content: '露营' })
    expect(() => buildChatMessages('露营', 'a'.repeat(50_001), [])).toThrow(/精简/)
    expect(() => buildChatMessages(' ', flow, [])).toThrow()
  })
  it('识别流程图、脑图等原始源码和围栏，保留说明文字', () => {
    for (const template of documentTemplates.slice(1)) {
      const code = extractMermaidBlocks(template.code)[0].code
      expect(() => checkGeneratedSource(code)).not.toThrow()
      expect(parseDiagramReply(code)).toEqual({ text: '', source: code })
      for (const tag of ['mermaid', 'MERMAID', '']) {
        const raw = '说明\n' + fenced(code, tag)
        expect(parseDiagramReply(raw.replaceAll('\n', '\r\n'))).toEqual({ text: '说明', source: code })
      }
    }
    expect(parseDiagramReply('~~~mermaid\n' + mind + '\n~~~').source).toBe(mind)
  })
  it('不把普通回答、其他语言或多份候选代码当作一张可写入的图', () => {
    expect(parseDiagramReply('你好！')).toEqual({ text: '你好！', source: '' })
    expect(parseDiagramReply(fenced(flow, 'js')).source).toBe('')
    expect(parseDiagramReply(fenced(flow) + '\n' + fenced(mind)).source).toBe('')
    expect(parseDiagramReply(marker + 'mermaid\n' + mind).source).toBe('')
  })
  it('外部资源、交互指令、跨围栏内容、自定义配置不进入自动渲染', () => {
    for (const code of [
      'graph TD\nA --> B\nclick A "https://example.org"',
      'graph TD\nA@{ img: "https://example.org/input.png" }',
      'flowchart LR\nA; click A callback',
      'flowchart TD\nA["<script>alert(1)</script>"]',
      'flowchart TD\nstyle A fill:url(https://example.org)',
      '%%{init: {}}%%\n' + flow,
      '---\nconfig:\n  themeCSS: body{}\n---\n' + mind,
      flow + '\n' + marker + '\n# new',
    ]) expect(() => assistantEdit('原稿', 0, code)).toThrow()
  })
  it('从空文档生成源码，Markdown 正文后追加图表，保留已有内容', () => {
    expect(assistantEdit('', 0, mind)).toBe(mind)
    for (const text of ['# 需求\n\n第一步', '会议纪要', '# 图表\r\n\r\n正文']) {
      const newline = text.includes('\r\n') ? '\r\n' : '\n'
      expect(assistantEdit(text, 0, mind)).toBe(text + newline.repeat(2) + fenced(mind).replaceAll('\n', newline))
    }
    expect(assistantEdit('# 未结束的围栏\n' + marker + 'text\n正文', 0, mind)).toBeNull()
  })
  it('随机选择重复图块时，仅更新目标，保留混合围栏、换行符和其他图块', () => {
    fc.assert(fc.property(fc.array(fc.tuple(fc.constantFrom('\n', '\r', '\r\n'), fc.constantFrom(marker, '~~~', marker + '\x60')),
      { minLength: 1, maxLength: 12 }), fc.nat(), (variants, seed) => {
      const selected = seed % variants.length
      const render = (update: boolean) => variants.map(([ending, border], i) =>
        ['## 图 ' + i, '', border + 'mermaid', ...(update && selected === i ? mind : flow).split('\n'), border, '保留正文', ''].join(ending)).join('')
      const next = assistantEdit(render(false), selected, mind)
      expect(next).toBe(render(true))
    }))
  })
})
