import { readRecovery } from './diagramIssue'
import { DOCUMENT_EXTENSION } from './libraryFile'
import { isDiagramSource } from './mermaidSourceLines'
import { createWorkDocument, importWorkDocument, parseDocumentContent } from './workDocuments'

export const MARKDOWN_EXTENSION = '.md'
const format = 'mermaid-image-studio-markdown'
const tick = '\x60'

export function companion(name: string) {
  if (!name.endsWith(MARKDOWN_EXTENSION)) throw new Error('请选择 Markdown 文档。')
  return name.slice(0, -MARKDOWN_EXTENSION.length) + DOCUMENT_EXTENSION
}

// Markdown is the source of truth. Only wrap a raw diagram. Preserve actual
// Markdown, including its prose, existing fences, front matter and line endings.
export function splitDocument(source: string, previous?: { source: string; config: string; document: { code: string } }) {
  const { title, settings, recovery, code } = importWorkDocument(source, true)
  if (/[\ud800-\udfff]/u.test(code)) throw new Error('正文包含不完整的 Unicode 字符，请先修正。')
  let markdown = code
  const raw = isDiagramSource(code) && !/^ {0,3}(?:\x60{3,}|~{3,})[ \t]*mermaid[ \t]*$/im.test(code)
  const newline = /[\r\n]$/.test(code)
  if (previous?.document.code === code) {
    // Preserve an external editor's fence style and trailing whitespace when only settings change.
    markdown = previous.source
  } else if (raw) {
    const eol = code.match(/\r\n?|\n/)?.[0] ?? '\n'
    let length = 3
    for (const row of code.matchAll(/^ {0,3}(\x60{3,})[ \t]*$/gm)) length = Math.max(length, row[1].length + 1)
    const fence = tick.repeat(length)
    markdown = fence + 'mermaid' + eol + code + (newline ? '' : eol) + fence + eol
  }
  const config = JSON.stringify({ format, version: 1, title, settings, source: raw ? 'mermaid' : 'markdown',
    ...(raw && newline ? { finalNewline: true } : {}), recovery }, null, 2)
  if (previous && config !== previous.config && JSON.stringify(readCompanion(config)) === JSON.stringify(readCompanion(previous.config))) {
    return { markdown, config: previous.config }
  }
  return { markdown, config }
}

export function readCompanion(config: string) {
  const item = JSON.parse(config)
  if (item?.format !== format || item.version !== 1 || typeof item.title !== 'string' ||
    !['mermaid', 'markdown'].includes(item.source) || (item.finalNewline !== undefined && item.finalNewline !== true) ||
    'code' in item) throw new Error('文档配置格式无效。')
  const { settings } = parseDocumentContent({ code: '', settings: item.settings })
  return { title: item.title as string, settings, raw: item.source === 'mermaid', newline: item.finalNewline === true,
    recovery: readRecovery(item.recovery) }
}

function unwrap(markdown: string, newline: boolean) {
  const open = /^(\x60{3,})mermaid(\r\n?|\n)/.exec(markdown)
  if (!open) return markdown
  // External editors may have added prose or another diagram. Unwrap only
  // when our original outer fence is still the entire file.
  for (const row of markdown.matchAll(/^ {0,3}(\x60{3,})[ \t]*(?:\r\n?|\n|$)/gm)) {
    if (row[1].length < open[1].length) continue
    if (row.index + row[0].length !== markdown.length) return markdown
    const body = markdown.slice(open[0].length, row.index)
    return newline ? body : body.replace(/(?:\r\n?|\n)$/, '')
  }
  return markdown
}

export function joinDocument(markdown: string, config: string) {
  const { title, settings, raw, newline, recovery } = readCompanion(config)
  const code = raw ? unwrap(markdown, newline) : markdown
  const doc = createWorkDocument({ code, settings }, title)
  if (recovery) doc.recovery = recovery
  return doc
}
