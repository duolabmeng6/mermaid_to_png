import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { assistantEdit, buildChatMessages, checkGeneratedSource, parseDiagramReply } from './aiDiagram'
import { nodeColorPresets } from './nodeColors'
import { extractMermaidBlocks } from './extractMermaidBlocks'
import { documentTemplates } from '../data/examples'

const marker = '\x60\x60\x60'
const flow = 'flowchart TD\nA["接单"] --> B{"库存充足？"}\nB --> C["出库"]'
const mind = 'mindmap\n  root((露营))\n    餐食\n    装备'
const fenced = (code: string, tag = 'mermaid') => [marker + tag, code, marker].join('\n')

describe('AI 对话上下文与方案', () => {
  it.each([
    'agentflow LR\n  A[整理单据] --> B[核对发票]',
    'usecase-beta\n  actor Staff(员工)\n  Staff --> submit(提交发票)',
    'c4-beta context\n  person author "提交发票"',
    'treeView\n  差旅报销/\n    发票.pdf',
    'ISHIKAWA\n  核对发票\n    流程',
    'journey section 申请\n  提交发票: 5: 员工',
    'radar-beta title 审批\n  axis a["发票"], b["单据"], c["合规"]\n  curve office{5,6,7}',
  ])('保留 Mermaid 13 声明并在原位置改图 %s', source => {
    const updated = source.replace('发票', '行程单')
    expect(parseDiagramReply(updated).source).toBe(updated)
    expect(assistantEdit(source, 0, updated)).toBe(updated)
    expect(assistantEdit(fenced(source), 0, updated)).toBe(fenced(updated))
  })

  it.each(['graph theory', 'pie chart', 'journey map', 'info', 'info about travel', 'requirement summary',
    'usecase 文档', 'agentflow 指南', 'architecture guide', 'radar chart', 'cynefin map', 'sankey details',
    'flowchart 说明', 'gantt chart', 'treemap for analytics', 'gitGraph tips', 'xychart example'])('不把 %s 开头的笔记替换为图', heading => {
    const note = heading + '\n差旅报销说明'
    expect(parseDiagramReply(note).source).toBe('')
    expect(assistantEdit(note, 0, flow)).toBe(note + '\n\n' + fenced(flow))
  })

  it('保留同一行的方向、标题和首条语句', () => {
    for (const header of ['gitGraph TB:', 'pie showData title 费用', 'cynefin-beta:', 'treemap "车费": 5',
      'xychart horizontal', 'gantt 还款 : a, 2027-01-01, 1d', 'architecture service api(server)[审核]']) {
      expect(parseDiagramReply(header).source).toBe(header)
    }
  })

  it('保留含注释的版本信息图声明', () => {
    const source = '%% 预览版本\ninfo %% 版本\nshowInfo'
    expect(parseDiagramReply(source).source).toBe(source)
    expect(assistantEdit(source, 0, flow)).toBe(flow)
  })

  it.each(['json', 'json-beta', 'yaml', 'yaml-beta'])('识别 %s 数据图并原位应用修改，保留正文', header => {
    const raw = header + '\n' + (header.startsWith('yaml') ? '附件:\n  - 发票' : '{"附件": ["发票"]}')
    const updated = raw.replace('发票', '行程单')
    expect(parseDiagramReply(updated).source).toBe(updated)
    expect(assistantEdit(raw, 0, updated)).toBe(updated)
    const note = '附件说明\n\n' + fenced(raw) + '\n\n完'
    expect(assistantEdit(note, 0, updated)).toBe(note.replace('发票', '行程单'))
    const prose = header + ' 文件示例\n请补充附件'
    expect(parseDiagramReply(prose).source).toBe('')
    expect(assistantEdit(prose, 0, updated)).toBe(prose + '\n\n' + fenced(updated))
  })

  it('默认的流程图配色示例复用工具栏色值，只放在系统消息中', () => {
    const question = '生成退款流程图'
    const [system, user] = buildChatMessages(question, undefined, [])
    expect(system.role).toBe('system')
    expect(user).toEqual({ role: 'user', content: question })
    const colors = nodeColorPresets.filter(preset => preset.meaning)
    expect(colors.map(preset => preset.name)).toEqual(expect.arrayContaining(['蓝色', '绿色', '橙色', '红色']))
    for (const { meaning, colors: { fill, stroke, color } } of colors) {
      const example = system.content.split('\n').find(line => line.startsWith(meaning!))
      expect(example).toContain('style ID fill:' + fill + ',stroke:' + stroke + ',color:' + color)
    }
    expect(system.content).toContain('不配色')
    expect(system.content).toContain('脑图等其他图表不要套用')
  })
  it('彩色方案能直接使用，续改和修复时保留原始配色与节点 ID', () => {
    const original = flow + '\nstyle B fill:#fedcba,stroke:#123456,color:#456789'
    const { source } = parseDiagramReply(fenced(original))
    expect(assistantEdit('', 0, source)).toBe(original)
    for (const kind of ['editor', 'previous', 'repair'] as const) {
      const [system, user] = buildChatMessages('增加核对步骤', { kind, source }, [])
      expect(system.content).toContain('保留已有 style')
      expect(user.content).toContain(fenced(original))
    }
  })
  it('自定义规则完整替换系统消息，不改变当前图、对话或本地安全检查', () => {
    const rules = '图像工坊\n使用团队配色并输出 Mermaid 代码块。'
    const history = [{ prompt: '生成流程', result: parseDiagramReply('上次说明\n' + fenced(flow)) }]
    for (const kind of ['editor', 'previous', 'repair', undefined] as const) {
      const base = kind && { kind, source: flow }
      const messages = buildChatMessages('改图', base, history, false, rules)
      expect(messages[0]).toEqual({ role: 'system', content: rules })
      expect(messages.slice(1)).toEqual(buildChatMessages('改图', base, history).slice(1))
    }
    expect(() => buildChatMessages('绘图', undefined, [], false, '\n')).toThrow(/提示词/)
    expect(() => checkGeneratedSource(flow + '\nclick A "https://example.test/"')).toThrow()
  })
  it('只带当前图和最近对话，空白模式只发送问题及当前会话', () => {
    const history = Array.from({ length: 9 }, (_, i) => ({ prompt: 'Q' + i, result: parseDiagramReply('A' + i) }))
    const editor = { kind: 'editor', source: flow } as const
    const messages = buildChatMessages('添加分支', editor, history)
    expect(messages[0].role).toBe('system')
    expect(messages.slice(1, 3)).toEqual([{ role: 'user', content: 'Q3' }, { role: 'assistant', content: 'A3' }])
    expect(messages.at(-1)?.content).toContain(fenced(flow))
    expect(messages.at(-1)?.content).toContain('添加分支')
    const blank = buildChatMessages('露营', undefined, [])
    expect(blank).toHaveLength(2)
    expect(blank.at(-1)).toEqual({ role: 'user', content: '露营' })
    expect(() => buildChatMessages('露营', { ...editor, source: 'a'.repeat(50_001) }, [])).toThrow(/精简/)
    expect(() => buildChatMessages(' ', editor, [])).toThrow()
  })
  it('追问只附上一份完整底图，保留文字对话，排除旧版本和中断的请求', () => {
    const first = '画一张订单退款流程图，包含审核和驳回。'
    const source = 'flowchart TD\nA[提交退款] --> B[客服审核] --> C{通过?}\nC -->|是| D[原路退款]\nC -->|否| E[驳回]'
    const prompt = '客服审核流程后面加入 主管审核'
    const history = [
      { prompt: '旧图', result: parseDiagramReply(fenced(mind)) },
      { prompt: first, result: parseDiagramReply('保留两条分支。\n' + fenced(source)) },
      { prompt: '通过以后呢？', result: parseDiagramReply('执行原路退款。') },
      { prompt: '已停止的请求' },
    ]
    const messages = buildChatMessages(prompt, { kind: 'previous', source }, history)
    expect(messages.slice(-5, -1)).toEqual([
      { role: 'user', content: first }, { role: 'assistant', content: '保留两条分支。' },
      { role: 'user', content: '通过以后呢？' }, { role: 'assistant', content: '执行原路退款。' },
    ])
    expect(messages.filter(m => m.content.includes('mermaid\n'))).toHaveLength(1)
    expect(messages.at(-1)?.content).toContain(fenced(source))
    expect(messages.at(-1)?.content.endsWith(prompt)).toBe(true)
    expect(messages.some(m => m.content.includes('已停止的请求') || m.content.includes('露营'))).toBe(false)
  })
  it('完整保留 5 万字符底图，独立于文字历史的轮数和长度限制', () => {
    const source = (flow + '\n%% ').padEnd(50_000, '图')
    const history = [
      { prompt: '创建原图', result: parseDiagramReply(fenced(source)) },
      ...Array.from({ length: 12 }, (_, i) => ({ prompt: 'Q' + i, result: parseDiagramReply('A' + i) })),
      { prompt: '长篇解释', result: parseDiagramReply('字'.repeat(36_001)) },
    ]
    const messages = buildChatMessages('修改', { kind: 'previous', source }, history)
    expect(messages).toHaveLength(14)
    expect(messages[1].content).toBe('Q6')
    expect(messages.at(-1)?.content).toContain(fenced(source))
    expect(messages.slice(1, -1).reduce((sum, m) => sum + m.content.length, 0)).toBeLessThanOrEqual(36_000)
  })
  it('改用当前图或修正失败方案时，不混入上次生成的图表', () => {
    const history = [{ prompt: '生成脑图', result: parseDiagramReply(fenced(mind)) }]
    for (const kind of ['editor', 'repair'] as const) {
      const source = kind === 'editor' ? flow : 'flowchart TD\nA --> ['
      const messages = buildChatMessages('修改', { kind, source }, history)
      expect(messages[2].content).toBeTruthy()
      expect(messages.at(-1)?.content).toContain(fenced(source))
      expect(messages.some(m => m.content.includes('露营'))).toBe(false)
    }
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
