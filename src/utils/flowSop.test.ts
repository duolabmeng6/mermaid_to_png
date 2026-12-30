import { describe, expect, it } from 'vitest'
import { flowchartStructure } from './editFlowchartNode'
import { makeSop, sopMarkdown, sopRows } from './flowSop'
import { diagramRef } from './documentLinks'
import { extractMermaidBlocks } from './extractMermaidBlocks'
import { makeSopDraft, restoreSopDraft, validSopDraft } from './sopDraft'
import { sopWord } from './sopWord'
import { strFromU8, unzipSync } from 'fflate'
import type { OfficeDiagram } from './officeDiagram'

function diagram(code: string): OfficeDiagram {
  const { labels, edges } = flowchartStructure(code)
  const ids = [...labels.keys()]
  return {
    svg: '', width: 600, height: 400, starts: [0], kind: 'flow',
    nodes: [...labels.values()].map(label => ({ label, x: 0, y: 0, width: 10, height: 10 })),
    edges: edges.map(edge => ({ from: ids.indexOf(edge.from), to: ids.indexOf(edge.to), label: edge.label })),
  }
}

describe('SOP export', () => {
  it('本机草稿按步骤标识和文字恢复，同名行重排后正确匹配，改名、备注和资料不混入', () => {
    const source = 'flowchart TD\nA[复核] --> B[付款]\nA --> D[复核]'
    const page = diagramRef(extractMermaidBlocks(source),0)
    const initial = makeSop(diagram(source), '申请', source)
    const edited = structuredClone(initial)
    expect(makeSopDraft(edited, initial, page)).toBeUndefined()
    edited.steps[0].owner = '小李'
    edited.steps[1].description = '交接单'
    edited.steps[2].note = '未勾选内容'
    edited.steps[2].owner = '小张'
    const draft = makeSopDraft(edited, initial, page)!
    expect(validSopDraft(draft)).toBe(true)
    expect(JSON.stringify(draft)).not.toContain('未勾选内容')
    const other = 'flowchart TD\nA[复核] --> D[复核]\nA --> B[补单]'
    const { doc, skipped } = restoreSopDraft(makeSop(diagram(other), '新标题', other), draft)
    expect(skipped).toBe(1)
    expect(doc.title).toBe('新标题')
    expect(doc.steps.map(step => step.owner)).toEqual(['小李', '小张', ''])
    expect(doc.steps[2].description).toBe('')
    expect(doc.steps[0].outcomes[0]).toContain('第 2 步「复核」')
  })
  it('keeps repeated names, alternate starts, missing conditions and back edges distinct', () => {
    const src = 'flowchart LR\nA[【员工】提交] --> B[主管审批]\nX[提交] --> B\nB -->|通过| C[完成]\nB --> D[提交]\nD --> B\nE[讨论] --> F[修改] --> E'
    const sop = makeSop(diagram(src), '测试', src)
    expect(sop.steps).toHaveLength(7)
    expect(sop.start).toBe('第 1 步「【员工】提交」、第 2 步「提交」')
    expect(sop.end).toBe('第 4 步「完成」')
    expect(sop.steps[0].owner).toBe('员工')
    expect(sop.steps[2]).toMatchObject({ owner: '主管', outcomes: ['通过 → 第 4 步「完成」','分支 2（待补条件） → 第 5 步「提交」'] })
    expect(sop.steps[4].outcomes).toEqual(['第 3 步「主管审批」'])
    expect(sop.steps[6].outcomes).toEqual(['第 6 步「讨论」'])
    expect(sop.warnings.length).toBeGreaterThan(0)
  })
  it('reports an isolated loop, declines charts without known directions', () => {
    const src = 'flowchart TD\nA --> B --> A'
    const chart = diagram(src)
    const sop = makeSop(chart, '', src)
    expect(sop.start).toContain('未指定')
    expect(sop.end).toContain('未找到')
    expect(sopMarkdown(sop, false)).toContain('## 待核对')
    expect(() => makeSop({ ...chart, starts: [] }, '', src)).toThrow('单向流程图')
  })
  it('escapes markup in text and keeps notes opt-in in both formats', async () => {
    const src = 'flowchart TD\nA[开始] --> B[结束]'
    const chart = diagram(src)
    chart.nodes[0].annotation = { note: '隐私备注', url: 'https://not-included.example/' }
    const doc = makeSop(chart, '费用 & <报销> 💰', src)
    doc.purpose = '# 中文适用范围'
    doc.steps[0].description = '<img src=x>|换行\n[x](javascript:bad)'
    expect(sopRows(doc, false)[1][4]).toBe('流程结束')
    const md = sopMarkdown(doc, false)
    expect(md).toContain('\\# 中文适用范围')
    expect(md).toContain('&lt;img src=x&gt;\\|换行<br>\\[x\\]')
    expect(md).not.toMatch(/隐私备注|https:/)
    expect(sopMarkdown(doc, true)).toContain('隐私备注')
    for (const notes of [true, false]) {
      const word = sopWord(doc, notes)
      const parts = unzipSync(new Uint8Array(await word.arrayBuffer()))
      const xml = strFromU8(parts['word/document.xml'])
      const grid = [...xml.matchAll(/<w:gridCol w:w="(\d+)"/g)].map(([, width]) => Number(width))
      expect(grid.reduce((a,b) => a+b, 0)).toBe(10146)
      // Minimum number of 10 pt CJK characters after horizontal cell padding.
      for (const [i, chars] of [2, 8, 5, 12, 17].entries()) expect(grid[i] - 220).toBeGreaterThanOrEqual(chars * 200)
      expect(xml).toContain('费用 &amp; &lt;报销&gt; 💰')
      expect(xml.includes('隐私备注')).toBe(notes)
      expect(xml).not.toMatch(/<img|not-included/)
      expect(parts['word/media/diagram.png']).toBeUndefined()
    }
  })
})
