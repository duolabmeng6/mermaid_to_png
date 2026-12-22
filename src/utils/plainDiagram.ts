import type { DiagramExample } from '../types/diagram'

// Offer a conversion only for unambiguous text. Never interpret embedded
// Mermaid statements, front matter or Markdown fences as node definitions.
export function plainDiagram(input: string): DiagramExample | undefined {
  if (input.length > 12000 || /[`~<>{}\[\];]|%%|^\s*(?:graph|flowchart|mindmap|sequenceDiagram|classDiagram|erDiagram)\b/i.test(input)) return
  const text = input.trim()
  const lines = text.split(/\r?\n/).filter(line => line.trim())
  if (lines.length === 1) {
    const steps = text.split(/→|->|=>/).map(step => step.trim())
    if (steps.length < 2 || steps.length > 100 || steps.some(step => !step || step.endsWith('-'))) return
    const nodes = steps.map((step, i) => 'N' + i + '["' + step.replaceAll('"', '#quot;') + '"]')
    return { id: 'plain-flow', name: '文字流程图', code: 'flowchart TD\n  ' + nodes.join(' --> ') }
  }
  if (lines.length < 2 || lines.length > 100 || /[()"]/.test(text)) return
  const levels = [0]
  const code = ['mindmap']
  for (const [i, line] of lines.entries()) {
    const indent = line.match(/^\s*/)![0].replaceAll('\t', '    ').length
    if (i && !indent) return
    if (indent > levels[levels.length - 1]) levels.push(indent)
    while (levels.length && levels[levels.length - 1] > indent) levels.pop()
    if (levels[levels.length - 1] !== indent || levels.length > 12) return
    code.push('  '.repeat(levels.length) + 'N' + i + '[' + line.trim() + ']')
  }
  return { id: 'plain-mind', name: '大纲脑图', code: code.join('\n') }
}
