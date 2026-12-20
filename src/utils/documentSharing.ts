import { decodeFoldedBranch } from './editMindmapNode'
import { decodeNodeAnnotation, encodeCommentData } from './nodeAnnotation'

// Operate on metadata lines in the original file, including hidden subtrees
// and unfinished Markdown. Never expand, re-order or re-indent the user's map.
const marker = /%%[ \t]*mermaid-image-studio:(?:node-note|flow-note|fold):/i
const line = /^([ \t]*%%[ \t]*mermaid-image-studio:(node-note|flow-note|fold):v1[ \t]+)([^\r\n]*)(\r\n?|\n|$)/gim

export function sharingOptions(source: string) {
  if (!marker.test(source)) return
  let notes = 0
  let links = 0
  let records = 0
  let unreadable = false
  function clean(text: string, depth = 0): string {
    if (!marker.test(text)) return text
    if (depth > 64) { unreadable = true; return text }
    let result = ''
    let cursor = 0
    for (const match of text.matchAll(line)) {
      const [raw, prefix, kind, payload, ending] = match
      const before = text.slice(cursor, match.index)
      if (marker.test(before)) unreadable = true
      result += before
      cursor = match.index + raw.length
      if (kind.toLowerCase() === 'fold') {
        const branch = decodeFoldedBranch(payload.trim())
        if (!branch) { unreadable = true; continue }
        const nested = clean(branch.source, depth + 1)
        result += nested === branch.source ? raw : prefix + encodeCommentData({
          version: 1, indent: branch.indent, source: nested, count: branch.count,
        }) + ending
        continue
      }
      const annotation = decodeNodeAnnotation(payload.trim())
      if (!annotation) { unreadable = true; continue }
      records++
      if (annotation.note) notes++
      if (annotation.url) links++
      if (!ending) result = result.replace(/(?:\r\n?|\n)$/, '')
    }
    const tail = text.slice(cursor)
    if (marker.test(tail)) unreadable = true
    return result + tail
  }
  const code = clean(source)
  if (!unreadable && !records) return
  // Refuse to label a file clean when even one encoded branch is unaccounted for.
  return { notes, links, code: unreadable ? null : code }
}

export type SharingOptions = NonNullable<ReturnType<typeof sharingOptions>>
