import { diagramHeader } from './mermaidSourceLines'
import { previewSourceLine, type SourceSpan } from './previewSource'

export interface TextEdit {
  original: string
  anchor: Element
  invalid?: string
  label: string
  jsonType?: 'string' | 'number' | 'boolean'
  apply: (value: string) => string | null
}

const safeText = (value: string) => !!value && !/["<>%\\\r\n]/.test(value)
const field = /^[\p{L}_*][\p{L}\p{M}\d_.*()[\],-]*$/u

// Preserve identifiers used by links and styles. Mermaid accepts a separate
// alias declaration even when a table only appears in a relationship.
export function entityTitle(source: string, id: string, label: string) {
  const declaration = /^(\s*)("[^"]+"|[^\s[{]+)(?:\s*\[([^\]]+)\])?(?=\s*(?:\{|%%|$))/gm
  for (const match of source.matchAll(declaration)) {
    if (match[2].replaceAll('"', '') !== id) continue
    const shown = match[3]?.replaceAll('"', '').trim() ?? id
    if (shown !== label) continue
    const offset = match.index + match[1].length
    return (value: string) => safeText(value) && !/[\[\]]/.test(value)
      ? source.slice(0, offset) + match[2] + '["' + value + '"]' + source.slice(match.index + match[0].length)
      : null
  }
  if (label !== id || !/^[\p{L}_][\p{L}\d_-]*$/u.test(id)) return
  return (value: string) => safeText(value) && !/[\[\]]/.test(value) ? source + '\n  ' + id + '["' + value + '"]' : null
}

export function fieldEdit(row: string, column: string, label: string) {
  const parts = /^(\s*)(\S+)(\s+)(\S+)(?:\s+((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*))?(?:\s+"([^"]*)")?\s*(?:%%.*)?$/i.exec(row)
  if (!parts) return
  const index = ['type', 'name', 'keys', 'comment'].indexOf(column)
  const current = [parts[2], parts[4], parts[5], parts[6]][index]
  if (!current || current.replace(/\s/g, '') !== label.replace(/\s/g, '')) return
  const nameStart = parts[1].length + parts[2].length + parts[3].length
  const start = [parts[1].length, nameStart, row.indexOf(current, nameStart + parts[4].length), row.indexOf('"') + 1][index]
  return (value: string) => {
    if (index < 2 && (!field.test(value) || /^(PK|FK|UK)\b/i.test(value))) return null
    if (index === 2 && !/^(PK|FK|UK)(\s*,\s*(PK|FK|UK))*$/i.test(value)) return null
    if (index === 3 && !safeText(value)) return null
    return row.slice(0, start) + value + row.slice(start + current.length)
  }
}

// A Git commit or Wardley component can be referenced in other statements.
// Validate every token before changing any. Tags, notes and titles stay literal.
export function symbolEdit(source: string, span: SourceSpan, label: string) {
  const symbols = span.symbols ?? []
  const matches = symbols.filter(s => s.name === label).sort((a, b) => a.range.start - b.range.start)
  if (matches.filter(s => s.role === 'def').length !== 1 ||
      !matches.some(({ range }) => range.start >= span.start && range.end <= span.end)) return
  const parts: string[] = []
  let offset = 0
  for (const { range: { start, end } } of matches) {
    const token = source.slice(start, end)
    if (start < offset || (token !== label && token !== '"' + label + '"')) return
    parts.push(source.slice(offset, start))
    offset = end
  }
  parts.push(source.slice(offset))
  return (value: string) => safeText(value) && !symbols.some(s => s.name === value)
    ? parts.join('"' + value + '"') : null
}

// Restrict free-form editing to a single literal. Never replace references,
// generated tick labels, syntax keywords or every occurrence of a name.
export function literalEdit(row: string, label: string, diagram: string) {
  const start = row.indexOf(label)
  if (start < 0 || row.lastIndexOf(label) !== start) return
  const before = row.slice(0, start)
  const after = row.slice(start + label.length)
  const quoted = before.endsWith('"') && after.startsWith('"')
  if (diagram === 'json') {
    if (quoted && !/^"\s*:/.test(after)) return (value: string) => before.slice(0, -1) + JSON.stringify(value) + after.slice(1)
    return
  }
  // Display aliases keep every message endpoint bound to the original actor.
  const actor = diagram === 'sequenceDiagram' && row.match(/^(\s*(?:participant|actor)\s+)(\S+)(?:\s+as\s+(.+))?$/)
  if (actor && (actor[3] ?? actor[2]) === label) {
    return (value: string) => safeText(value) && !value.includes(';') ? actor[1] + actor[2] + ' as ' + value : null
  }
  const message = /^(sequenceDiagram|stateDiagram|erDiagram)/.test(diagram) && /:\s*$/.test(before) && !after.trim()
  const milestone = diagram === 'timeline' && /:\s*$/.test(before) && /^\s*(?:$|:)/.test(after)
  const member = /^classDiagram/.test(diagram) && !before.trim() && !after.trim() && /^[+#~-]/.test(label)
  const task = /^(gantt|journey|timeline|quadrantChart)/.test(diagram) && !before.trim() && /^\s*:/.test(after)
  const title = /^\s*(title|section)\s+$/i.test(before) && !after.trim()
  const bracket = /^(kanban|block|architecture|swimlane)/.test(diagram) && before.endsWith('[') && after.startsWith(']')
  const plain = /^(ishikawa|treeView|timeline)/.test(diagram) && !before.trim() && !after.trim()
  if (!quoted && !message && !task && !title && !bracket && !plain && !milestone && !member) return
  return (value: string) => {
    if (!safeText(value) || (!quoted && /[;{}[\]]/.test(value)) || ((task || milestone) && value.includes(':'))) return null
    const text = message && diagram === 'erDiagram' ? '"' + value + '"' : value
    return before + text + after
  }
}

export function jsonValueEdit(source: string, range: string) {
  const [start, size] = range.split(':').map(Number)
  const raw = source.slice(start, start + size)
  const jsonType = raw.startsWith('"') ? 'string' : /^(true|false)$/.test(raw) ? 'boolean' : 'number'
  if (!raw || raw === 'null') return
  const label = jsonType === 'string' ? JSON.parse(raw) as string : raw
  return { label, jsonType, apply(value: string) {
    if (jsonType === 'string') value = JSON.stringify(value)
    else if (jsonType === 'boolean') {
      value = value === '是' ? 'true' : value === '否' ? 'false' : value.toLowerCase()
      if (value !== 'true' && value !== 'false') return null
    } else if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value)) return null
    return source.slice(0, start) + value + source.slice(start + size)
  } } as const
}

export function previewTextEdit(source: string, event: MouseEvent, hit: Element, span?: SourceSpan): TextEdit | undefined {
  const anchor = hit.closest('text, foreignObject')
  if (!anchor || !anchor.closest('.diagram svg') || anchor.closest('a')) return
  if (/^json\s/i.test(source)) {
    const edit = jsonValueEdit(source, anchor.getAttribute('data-json-value') ?? '')
    return edit && { original: source, anchor, ...edit }
  }
  const label = anchor.textContent?.trim()
  if (!label) return
  if (span?.symbols && anchor.matches('.commit-label, .wardley-node-label')) {
    const apply = symbolEdit(source, span, label)
    if (apply) return { original: source, anchor, label, apply, invalid: '请输入未被占用的名称，避免使用双引号等特殊字符。' }
    return
  }
  const entity = anchor.closest('g.node[id*="-entity-"], svg.erDiagram g.node[data-id]')
  const column = (anchor.getAttribute('class') ?? anchor.closest('.label')?.getAttribute('class'))?.match(/attribute-(type|name|keys|comment)/)?.[1]
  if (entity && !column) {
    const id = entity.getAttribute('data-id') ?? entity.id.split('-entity-').slice(1).join('-entity-').replace(/-\d+$/, '')
    const apply = entityTitle(source, id, label)
    if (apply) return { original: source, anchor, label, apply }
    return
  }
  if (!span) {
    if (column) return // Never guess between repeated ER fields.
    const line = previewSourceLine(source, event, undefined, hit)
    if (!line) return
    let start = 0
    for (let i = 1; i < line; i++) start = source.indexOf('\n', start) + 1
    const end = source.indexOf('\n', start)
    span = { start, end: end === -1 ? source.length : end }
  }
  const { start, end } = span
  const row = source.slice(start, end)
  const change = column ? fieldEdit(row, column, label) : literalEdit(row, label, diagramHeader(source)?.text ?? '')
  if (!change) return
  return { original: source, anchor, label, apply(value) {
    const next = change(value)
    return next == null ? null : source.slice(0, start) + next + source.slice(end)
  } }
}
