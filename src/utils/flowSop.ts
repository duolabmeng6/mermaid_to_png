import { flowchartStructure } from './editFlowchartNode'
import { reviewFlow } from './flowReview'
import type { OfficeDiagram } from './officeDiagram'

export interface SopStep {
  nodeId: string
  label: string
  owner: string
  description: string
  note: string
  outcomes: string[]
}
export interface Sop {
  title: string
  purpose: string
  start: string
  end: string
  steps: SopStep[]
  warnings: string[]
}

export function namedRole(label: string) {
  return label.match(/^(?:【([^】]{1,16})】|([^:：\n]{1,12})[:：]|(部门主管|主管|财务经理|财务|经办人|申请人|员工|人事|部门经理)(?=提交|复核|核对|填写|审核|审批|打款|签字|付款))/)?.slice(1).find(Boolean) ?? ''
}

// Enumerate each step once, including disconnected cycles. Step numbers identify
// targets even when several nodes have the same visible label.
export function makeSop(chart: OfficeDiagram, title: string, source: string): Sop {
  if (chart.kind !== 'flow' || !chart.starts.length) throw new Error('需要能识别走向的单向流程图。')
  const { nodes, edges } = chart
  const incoming = new Set(edges.map(edge => edge.to))
  const starts = nodes.map((_, i) => i).filter(i => !incoming.has(i))
  const next = nodes.map(() => [] as typeof edges)
  for (const edge of edges) next[edge.from].push(edge)
  const order = new Set(starts)
  for (const i of order) for (const edge of next[i]) order.add(edge.to)
  nodes.forEach((_, i) => order.add(i))
  const numbers = new Map([...order].map((i, index) => [i, index + 1]))
  const target = (i: number) => '第 ' + numbers.get(i) + ' 步「' + nodes[i].label + '」'
  const graph = flowchartStructure(source)
  const ids = [...graph.labels.keys()]
  const steps = Array.from(order, i => {
    const { label, annotation } = nodes[i]
    const outcomes = next[i].map(({ label: condition, to }, j) => {
      const when = condition || (next[i].length > 1 ? '分支 ' + (j + 1) + '（待补条件）' : '')
      return (when ? when + ' → ' : '') + target(to)
    })
    return { nodeId: ids[i], label, owner: namedRole(label), description: '', note: annotation?.note ?? '', outcomes }
  })
  const warnings = reviewFlow(graph, new Set(graph.labels.keys()), edges.length).map(issue => issue.message)
  return {
    title, purpose: '', steps, warnings,
    start: starts.map(target).join('、') || '未指定起点，请确认从哪一步开始',
    end: [...order].filter(i => !next[i].length).map(target).join('、') || '未找到结束步骤，请核对回路',
  }
}

export function sopHeadings() {
  return ['序号', '操作步骤', '负责人', '操作说明', '条件与去向']
}
export function sopRows(sop: Sop, notes: boolean) {
  return sop.steps.map((step, i) => [
    String(i + 1), step.label, step.owner.trim() || '待填写',
    [step.description.trim(), notes ? step.note : ''].filter(Boolean).join('\n') || '—',
    step.outcomes.join('\n') || '流程结束',
  ])
}
function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\|\x60*_[\]~]/g, '\\$&').replace(/\r\n?|\n/g, '<br>')
}

export function sopMarkdown(sop: Sop, notes: boolean) {
  const row = (cells: string[]) => '| ' + cells.map(escape).join(' | ') + ' |'
  const lines = ['# ' + escape(sop.title.trim() || '标准操作流程'), '']
  if (sop.purpose.trim()) lines.push(escape(sop.purpose.trim()).replace(/^([#=+-]|\d+[.)])/, '\\$1'), '')
  lines.push('- 起点　' + escape(sop.start), '- 终点　' + escape(sop.end), '',
    '## 操作步骤', '', row(sopHeadings()), row(sopHeadings().map(() => '---')), ...sopRows(sop, notes).map(row))
  if (sop.warnings.length) lines.push('', '## 待核对', '', ...sop.warnings.map(item => '- ' + escape(item)))
  return lines.join('\n') + '\n'
}
