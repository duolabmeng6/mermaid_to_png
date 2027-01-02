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

export const flowDeclaration = /^(\uFEFF?[ \t]*(?:flowchart(?:-elk)?|graph))(?:[ \t]+(TB|TD|BT|RL|LR))?([ \t]*)(?=;|%%|$)/
// Reject ordinary headings such as "graph theory" and "pie chart" before
// offering the whole note as an AI reference or wrapping it for WebDAV.
const headers = /^(?:mindmap|sequenceDiagram|classDiagram|stateDiagram|erDiagram|timeline|quadrantChart|eventmodeling|block|packet|kanban|zenuml|requirementDiagram|C4(?:Context|Container|Component|Dynamic|Deployment))\b/
const standalone = /^(?:(?:agentflow|swimlane)(?:-beta)?(?:\s+(?:TD|TB|BT|RL|LR))?|c4-beta(?:\s+(?:context|container|component|dynamic|deployment))?|(?:usecase|treeView|sankey)(?:-beta)?)(?=\s*(?:;|%%|$))/

// Some grammars also allow the first statement on the declaration line.
const statements = [
  /^pie(?=\s*(?:;|%%|$)|\s+(?:showData\s+)?(?:title\b|")|\s+showData\s*(?:%%|$))/,
  /^journey(?=\s*(?:;|%%|$)|\s+(?:title\b|section\b|\S[^:]*:\s*\d))/,
  /^gantt(?=\s*(?:;|%%|$)|\s+(?:(?:title|dateFormat|axisFormat|tickInterval|weekday|excludes|includes|todayMarker|weekend|section|accTitle|accDescr)\b|\S[^:]*:))/,
  /^gitGraph(?=\s*(?:;|%%|:|$)|\s+(?:(?:LR|TB|BT)\s*:|(?:commit|branch|checkout|switch|merge|cherry-pick)\b))/,
  /^xychart(?:-beta)?(?=\s*(?:;|%%|$)|\s+(?:vertical|horizontal|title|[xy]-axis|bar|line)\b)/,
  /^treemap(?:-beta)?(?=\s*(?:;|%%|$)|\s+(?:title\b|"))/,
  /^architecture(?:-beta)?(?=\s*(?:;|%%|$)|\s+(?:service|group|junction)\b)/,
  /^cynefin(?:-beta)?(?=\s*(?:;|%%|:|$)|\s+(?:title|complex|complicated|clear|chaotic|confusion)\b)/,
  /^(?:venn|wardley|radar|railroad(?:-ebnf|-abnf|-peg)?)(?:-beta)?(?=\s*(?:;|%%|$)|\s+(?:title|axis|curve|set|anchor|component)\b)/,
  /^ishikawa\b/i,
]

export const dataHeader = /^(?:json|yaml)(?:-beta)?$/i

export function isDiagramSource(source: string) {
  const first = diagramHeader(source)
  if (!first) return false
  const header = first.text
  if (/^info\b/.test(header)) return /^info(?:\s+showInfo)?$/.test(source.slice(first.start).replace(/%%[^\r\n]*/g, '').trim())
  return flowDeclaration.test(header) || dataHeader.test(header) || headers.test(header) || standalone.test(header) ||
    statements.some(pattern => pattern.test(header))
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
