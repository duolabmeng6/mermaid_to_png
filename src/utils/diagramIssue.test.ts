import { describe, expect, it } from 'vitest'
import { diagnoseDiagram, draftPayload, readRecovery } from './diagramIssue'
import { extractMermaidBlocks } from './extractMermaidBlocks'

const diagram = (code: string) => '# 图一\r\n~~~mermaid\r\ngraph LR\r\nA-->B\r\n~~~\r\n# 图二\r\n~~~mermaid\r\n\r\n' + code + '\r\n~~~'
const broken = diagram('flowchart TD\r\n A{通过?\r\n B[退回]')
const good = diagram('flowchart TD\r\n A{通过?}\r\n B[退回]')
describe('按图定位错误并恢复', () => {
  it('解析器报下一行时回查前一行的括号，保留 Markdown 文档实际行号', () => {
    const block = extractMermaidBlocks(broken)[1]
    expect(diagnoseDiagram('Parse error on line 3:', block, 1, 2)).toEqual({
      line: 10, hint: '第 2 张 · 检查文档第 10 行附近的花括号',
    })
    expect(diagnoseDiagram('on line 40', block, 1, 2)?.line).toBe(10)
    expect(diagnoseDiagram('', block, 1, 2)).toBeUndefined()
    expect(diagnoseDiagram('未识别', null, 0, 0)?.line).toBe(1)
  })
  it('忽略引号内的符号并提示缺少箭头目标', () => {
    const block = extractMermaidBlocks('graph LR\n  A["{"] -->')[0]
    expect(diagnoseDiagram('line: 2', block, 0, 1)?.hint).toContain('目标节点')
  })
  it('只保留同一位置、同一标题的上一个远端成功版，修好时移除', async () => {
    const valid = async (source: string) => source.includes('?}')
    const json = (code: string) => JSON.stringify({ code })
    const draft = JSON.parse(await draftPayload(json(broken), { code: good }, valid))
    expect(draft.code).toBe(broken)
    expect(draft.recovery).toEqual([{ index: 1, count: 2, title: '图二', code: extractMermaidBlocks(good)[1].code }])
    expect(JSON.parse(await draftPayload(json(broken + ' '), draft, valid)).recovery).toEqual(draft.recovery)
    expect(await draftPayload(json(good), draft, valid)).toBe(json(good))
    expect(await draftPayload(json(broken), { code: good.replace('图二', '另一图') }, valid)).toBe(json(broken))
    expect(readRecovery([{ ...draft.recovery[0], index: -1 }])).toBeUndefined()
    expect(readRecovery([{ ...draft.recovery[0], code: 'x'.repeat(512 * 1024 + 1) }])).toBeUndefined()
  })
})
