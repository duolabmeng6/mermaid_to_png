import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { marked } from 'marked'
import { companion, joinDocument, splitDocument } from './davMarkdown'
import { createWorkDocument, readSettings, serializeWorkDocument } from './workDocuments'

const settings = readSettings({ theme: 'forest', background: 'transparent', pngPadding: 0 })
const wrap = (code: string) => serializeWorkDocument(createWorkDocument({ code, settings }, '订单 · 审核'))
const fence = '\x60\x60\x60'

describe('WebDAV Markdown 与同名配置', () => {
  it.each(['json\n{"金额": 350}', 'yaml\r\n附件:\r\n  - 行程单\r\n',
    'usecase\n  actor Staff(员工)\n  Staff --> submit(提交发票)', 'agentflow LR\nA --> B'])('为原生图补充围栏并无损读回 %s', code => {
    const pair = splitDocument(wrap(code))
    expect(marked.lexer(pair.markdown)[0]).toMatchObject({ type: 'code', lang: 'mermaid' })
    expect(joinDocument(pair.markdown, pair.config).code).toBe(code)
  })

  it('原生图表生成常规 Markdown 代码块，配置不复制正文或本机状态', () => {
    const code = 'flowchart TD\n  A["提交工单"] --> B["客服审核"]'
    const pair = splitDocument(wrap(code))
    expect(companion('订单.草稿.md')).toBe('订单.草稿.mermaid-studio.json')
    expect(pair.markdown).toBe(fence + 'mermaid\n' + code + '\n' + fence + '\n')
    expect(marked.lexer(pair.markdown)[0]).toMatchObject({ type: 'code', lang: 'mermaid', text: code })
    expect(JSON.parse(pair.config)).toMatchObject({ title: '订单 · 审核', settings, source: 'mermaid' })
    expect(pair.config).not.toMatch(/提交工单|"code"|"sync"|"apiKey"|"id"/)
    expect(serializeWorkDocument(joinDocument(pair.markdown, pair.config))).toBe(wrap(code))
  })
  it('保留已有 Markdown 的正文、代码块、换行和末尾空格，不重复包裹', () => {
    const graph = fence + 'mermaid\nflowchart LR\n  A --> B\n' + fence
    for (const text of ['', '纯文本笔记', 'graph theory\n请复习', 'usecase 文档\n请校对', 'graph theory\n\n'+graph, 'pie chart\n~~~mermaid\nflowchart TD\nA-->B\n~~~', '---\ntitle: 交通\n---\n# 正文\n\n'+graph, graph,
      '# 开头\n'+graph+'\n\n说明\n~~~mermaid\nmindmap\n  根\n~~~\n  ',
      '~~~js\nconst n = 1\n~~~\r\n'+graph, graph.replace(/\n/g, '\r\n'), '# 未完成\n'+graph.slice(0, -3)]) {
      const pair = splitDocument(wrap(text))
      expect(pair.markdown).toBe(text)
      expect(joinDocument(pair.markdown, pair.config).code).toBe(text)
    }
  })
  it('只调整出图配置时不改写外部编辑器的空白，只改正文时保留外部 JSON 的排版', () => {
    const code = 'flowchart LR\nA --> B'
    const pair = splitDocument(wrap(code))
    const source = pair.markdown.trimEnd() + '  '
    const config = JSON.stringify(JSON.parse(pair.config))
    const previous = { source, config, document: joinDocument(source, config) }
    expect(previous.document.code).toBe(code)
    expect(splitDocument(wrap(code), previous)).toEqual({ markdown: source, config })
    expect(splitDocument(wrap(code + '\nB --> C'), previous).config).toBe(config)
    const renamed = serializeWorkDocument({ ...previous.document, title: '已重命名' })
    expect(splitDocument(renamed, previous).markdown).toBe(source)
  })
  it('纯图的围栏避开正文里的反引号，任意空白与行尾都能还原', () => {
    const tick = '\x60'
    fc.assert(fc.property(fc.constantFrom('\r', '\r\n', '\n'), fc.integer({ min: 0, max: 15 }),
      fc.integer({ min: 0, max: 5 }), fc.string({ maxLength: 25 }), (eol, n, breaks, label) => {
        const code = ['%% 备注', 'flowchart LR', 'A["'+label, tick.repeat(n), '"]'].join(eol) + eol.repeat(breaks)
        const pair = splitDocument(wrap(code))
        expect(pair.markdown.startsWith(tick.repeat(Math.max(3, n + 1))+'mermaid')).toBe(true)
        expect(joinDocument(pair.markdown, pair.config).code).toBe(code)
      }))
  })
  it('外部编辑器在代码块内改字会更新源码，增补标题和第二张图时保留全文', () => {
    const pair = splitDocument(wrap('mindmap\n  上班\n    交通'))
    const changed = pair.markdown.replace('交通', '路线')
    expect(joinDocument(changed, pair.config).code).toBe('mindmap\n  上班\n    路线')
    for (const external of ['# 计划\n'+changed, changed+'\n\n补充说明', changed+pair.markdown, changed.slice(0, -4)]) {
      expect(joinDocument(external, pair.config).code).toBe(external)
    }
  })
  it('前置配置和多种图表头都能包裹。拒绝缺少配置、旧单文件或损坏配置', () => {
    for (const code of ['---\ntitle: 原始图\n---\nflowchart LR\nA-->B', 'sequenceDiagram\nA->>B: Hello',
      'gantt\n  title 排期', 'classDiagram\nA <|-- B', 'stateDiagram-v2\n[*] --> 初始化', 'pie\n "甲" : 1']) {
      const pair = splitDocument(wrap(code))
      expect(pair.markdown).toContain(fence + 'mermaid')
      for (const invalid of ['', wrap(code), '{', pair.config.replace('"version": 1', '"version": 2')]) {
        expect(() => joinDocument(pair.markdown, invalid)).toThrow()
      }
    }
  })
})

it('手绘只随配对 JSON 同步，Markdown 保留原文', () => {
  const code = '# 审核\n~~~mermaid\nflowchart LR\n A --> B\n~~~'
  const doc = createWorkDocument({ code, settings: { ...settings, nodeSizing: { ...settings.nodeSizing, look: 'handDrawn' } } })
  const pair = splitDocument(serializeWorkDocument(doc))
  expect(pair.markdown).toBe(code)
  expect(joinDocument(pair.markdown, pair.config).settings.nodeSizing.look).toBe('handDrawn')
})

it('ELK 排版选择随配对配置往返，Markdown 保留原文', () => {
  const code = 'flowchart TD\n A --> B'
  const doc = createWorkDocument({ code, settings: { ...settings, nodeSizing: { ...settings.nodeSizing, engine: 'elk' } } })
  const pair = splitDocument(serializeWorkDocument(doc))
  expect(joinDocument(pair.markdown, pair.config).settings.nodeSizing.engine).toBe('elk')
})
