import { diagramHeader, scanMermaidSourceLines } from './mermaidSourceLines'

export type DiagramLayout = 'source' | 'horizontal' | 'vertical' | 'radial' | 'tree'

const declarationPattern = /^(\uFEFF?[ \t]*(?:flowchart(?:-elk)?|graph))(?:(?:[ \t]+)(?:TB|TD|BT|RL|LR))?([ \t]*)(?=;|%%|$)/
const directionPattern = /^([ \t]*direction[ \t]+)(?:TB|TD|BT|RL|LR)(?=[ \t]*(?:%%.*)?$)/
const subgraphPattern = /^[ \t]*subgraph\b/
const subgraphEndPattern = /^[ \t]*end(?:[ \t]*(?:%%.*)?)?$/

export function applyDiagramLayout(source: string, layout: DiagramLayout): string {
  if (layout === 'source' || layout === 'radial' || layout === 'tree') return source

  const header = diagramHeader(source)
  if (!header || !declarationPattern.test(header.text)) return source
  const direction = layout === 'horizontal' ? 'LR' : 'TD'
  let depth = 0
  let output = ''
  for (const line of scanMermaidSourceLines(source, header)) {
    if (line.protected) {
      output += line.content + line.ending
      continue
    }
    const { segments, comment } = line
    if (line.start === header.start) segments[0] = segments[0].replace(declarationPattern, `$1 ${direction}$2`)
    for (const [index, statement] of segments.entries()) {
      if (subgraphPattern.test(statement)) depth++
      else if (subgraphEndPattern.test(statement)) depth = Math.max(0, depth - 1)
      else if (depth) segments[index] = statement.replace(directionPattern, `$1${direction}`)
    }
    output += segments.join(';') + comment + line.ending
  }
  return output
}
