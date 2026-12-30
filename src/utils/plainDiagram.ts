import { flowDocumentTitle } from './workDocuments'
import { isDiagramSource } from './mermaidSourceLines'
import { plainTable } from './tableFlow'
import type { DiagramExample } from '../types/diagram'

const arrow = /(?:-{1,3}>|=>|→|⇒|➡️?|➜|⟶)/
const marker = /^(?:[-+*•·]\s+|(?:\d+|[一二三四五六七八九十百]+)[、.)）．](?!\d)\s*|[（(](?:\d+|[一二三四五六七八九十百]+)[)）]\s*)/
const diagram = /^(?:graph|flowchart(?:-elk)?|mindmap|sequenceDiagram|classDiagram|erDiagram|stateDiagram|gantt|pie|journey|timeline|gitGraph|quadrantChart|architecture|block|sankey|kanban|packet|xychart|json|C4\w+|subgraph|style|classDef|linkStyle)\b/i

// Only propose conversion. The original text stays intact until explicitly applied.
export function plainDiagram(input: string): DiagramExample | undefined {
  if (input.length > 12000 || diagram.test(input.trimStart()) || isDiagramSource(input)) return
  const table = plainTable(input)
  if (table) return table
  if (/[`~<{}\[\];]|%%|^\s*(?:#|---)/m.test(input)) return
  const lines = input.split(/\r?\n/).filter(line => line.trim())
  if (!lines.length || lines.length > 100) return
  const items = lines.map(line => ({
    indent: line.match(/^\s*/)![0].replaceAll('\t', '    ').length,
    text: line.trim().replace(marker, '').trim(),
  }))
  const base = Math.min(...items.map(item => item.indent))
  if (items.every(item => item.indent === base)) {
    const steps = items.flatMap(item => item.text.split(arrow).map(part => part.trim()))
    if (steps.length < 2 || steps.length > 100 || steps.some(step => !step || step.includes('>'))) return
    const nodes = steps.map((step, i) => 'N' + i + '["' + step.replaceAll('"', '#quot;') + '"]')
    return { id: 'plain-flow', name: flowDocumentTitle(steps[0]), code: 'flowchart TD\n  ' + nodes.join(' --> ') }
  }
  if (items[0].indent !== base) return
  const levels = [base]
  const code = ['mindmap']
  if (items.filter(item => item.indent === base).length > 1) code.push('  root((中心主题))')
  const prefix = code.length === 2 ? '  ' : ''
  for (const [i, { indent, text }] of items.entries()) {
    if (!text || /[>"]/.test(text)) return
    if (indent > levels[levels.length - 1]) levels.push(indent)
    while (levels.length && levels[levels.length - 1] > indent) levels.pop()
    if (levels[levels.length - 1] !== indent || levels.length > 12) return
    code.push(prefix + '  '.repeat(levels.length) + 'N' + i + '[' + text + ']')
  }
  return { id: 'plain-mind', name: prefix ? '大纲脑图' : items[0].text, code: code.join('\n') }
}
