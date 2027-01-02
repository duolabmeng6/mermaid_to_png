export interface MermaidSourceLine {
  start: number
  end: number
  content: string
  ending: string
  protected: boolean
  segments: string[]
  comment: string
}

// Only check the current token at '>'. Scanning every prefix is quadratic on
// long link labels. A comparison such as 3>2>1 is not an asymmetric node.
const asymmetricNode = /(?<=(?:^|[;&|]|[-.=~]{2}[-.=~>ox])[ \t]*[\p{L}\p{M}\p{N}_][\p{L}\p{M}\p{N}_-]*)>/uy
const lines = /([^\r\n]*)(\r\n?|\n|$)/g

/** Read only the first declaration, ignoring YAML, blank lines and Mermaid directives. */
export const diagramHeader = memoizeSource(source => {
  let first = true
  let frontmatter = false
  let directive = false
  for (const match of source.matchAll(lines)) {
    const text = match[1].trim()
    if (!text) continue
    if (first) {
      first = false
      if (text === '---') { frontmatter = true; continue }
    }
    if (frontmatter) {
      if (text === '---') frontmatter = false
      continue
    }
    if (directive || text.startsWith('%%{')) {
      directive = !text.includes('}%%')
      continue
    }
    if (!text.startsWith('%%')) return { text, start: match.index!, end: match.index! + match[0].length }
  }
})

const headers = /^(?:flowchart(?:-elk)?|graph|mindmap|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|gantt|pie|journey|gitGraph|timeline|quadrantChart|sankey(?:-beta)?|swimlane-beta|treeView-beta|eventmodeling|ishikawa(?:-beta)?|venn-beta|wardley-beta|cynefin-beta|railroad(?:-ebnf|-abnf|-peg)?-beta|xychart(?:-beta)?|block(?:-beta)?|packet(?:-beta)?|kanban|architecture-beta|zenuml|requirementDiagram|radar-beta|treemap(?:-beta)?|C4(?:Context|Container|Component|Dynamic|Deployment))\b/

// Structured data headers stand alone. Do not claim prose such as "json 文件说明".
export const dataHeader = /^(?:json|yaml)(?:-beta)?$/i

export function isDiagramSource(source: string) {
  const header = diagramHeader(source)?.text ?? ''
  return dataHeader.test(header) || headers.test(header)
}

/** Join physical lines inside flowchart labels so edits, annotations and style
 * markers can only operate on complete statements outside the preamble. */
export function scanMermaidSourceLines(source: string, header = diagramHeader(source)): MermaidSourceLine[] {
  const result: MermaidSourceLine[] = []
  let start = 0
  let segment = 0
  let segments: string[] = []
  let quoted = false
  let depth = 0
  let directive = false
  let description = false
  for (const match of source.matchAll(lines)) {
    const [row, text, ending] = match
    if (!row) break
    const end = match.index! + text.length
    const trimmed = text.trimStart()
    let comment = ''
    let protectedLine = !header || start < header.start
    if (!protectedLine) {
      if (directive || (!quoted && !depth && trimmed.startsWith('%%{'))) {
        directive = !trimmed.includes('}%%')
        protectedLine = true
      } else if (description || (!quoted && !depth && /^accDescr\s*\{/.test(trimmed))) {
        description = !trimmed.includes('}')
        protectedLine = true
      } else {
        let pipeLabel = false
        for (let i = 0; i < text.length; i++) {
          const char = text[i]
          if (quoted && char === '\\') { i++; continue }
          if (char === '"') { quoted = !quoted; continue }
          if (quoted) continue
          if (!depth && char === '|') pipeLabel = !pipeLabel
          if (pipeLabel) continue
          if (char === '%' && text[i + 1] === '%') { comment = text.slice(i); break }
          if (!depth && char === '>' && text[i - 1] !== '-' && text[i - 1] !== '=') {
            asymmetricNode.lastIndex = i
            if (asymmetricNode.test(text)) depth++
          } else if ('[({'.includes(char)) depth++
          else if (']})'.includes(char) && depth) depth--
          else if (char === ';' && !depth) {
            segments.push(source.slice(segment, match.index! + i))
            segment = match.index! + i + 1
          }
        }
        if ((quoted || depth) && end + ending.length < source.length) continue
      }
    }
    if (!protectedLine) segments.push(source.slice(segment, end - comment.length))
    result.push({ start, end, content: source.slice(start, end), ending, protected: protectedLine, segments, comment })
    segments = []
    start = segment = end + ending.length
  }
  return result
}

// A repeated ID or label stays in the index as null. Dropping it could
// make a different edge split or a note destination appear unique.
export function indexUnique<T>(nodes: Iterable<T>, identify: (node: T, index: number) => string | null = String) {
  const unique = new Map<string, T | null>()
  let index = 0
  for (const node of nodes) {
    const id = identify(node, index++)
    if (id !== null) unique.set(id, unique.has(id) ? null : node)
  }
  return unique
}

export function isEditableFlowchartNodeId(nodeId: string): boolean {
  return /^[\p{L}\p{M}\p{N}_-]+$/u.test(nodeId)
}

/** One immutable parse result, never a history of documents or very large imports. */
export function memoizeSource<T>(parse: (source: string) => T) {
  let previous: { source: string; value: T } | undefined
  return (source: string) => {
    if (previous?.source === source) return previous.value
    const value = parse(source)
    previous = source.length <= 128_000 ? { source, value } : undefined
    return value
  }
}
