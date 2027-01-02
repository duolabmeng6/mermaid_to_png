import { dataHeader, diagramHeader } from './mermaidSourceLines'

export interface MermaidBlock {
  title: string | null
  code: string
  startLine: number
  startOffset: number
  endOffset: number
}

const obviousMarkdownPattern = /^(?: {0,3}#{1,6}(?:[ \t]+|$)| {0,3}>| {0,3}(?:[-+*]|\d+[.)])[ \t]+| {0,3}(?:\*[ \t]*){3,}$| {0,3}(?:-[ \t]*){3,}$| {0,3}(?:_[ \t]*){3,}$|\[[^\]\r\n]+\]:[ \t]+|\|.*\|[ \t]*$)/m

// Only headings and fence candidates affect the scan. Leave the rest in the source.
const boundary = /^ {0,3}(`{3,}|~{3,}|#{1,6}(?=[ \t]|$))([^\r\n]*)(?:\r\n?|\n|$)/gm

export function countBreaks(source: string) {
  let count = 0
  for (let i = source.indexOf('\n'); i >= 0; i = source.indexOf('\n', i + 1)) count++
  for (let i = source.indexOf('\r'); i >= 0; i = source.indexOf('\r', i + 1)) {
    if (source[i + 1] !== '\n') count++
  }
  return count
}

export interface OpenFence { line: number; marker: string }

export function extractMermaidBlocks(source: string) {
  return scanMermaid(source).blocks
}

export function scanMermaid(source: string): { blocks: MermaidBlock[]; open?: OpenFence } {
  const blocks: MermaidBlock[] = []
  let title: string | null = null
  let fence: { marker: string; opening: number; start: number; mermaid: boolean } | null = null
  const header = diagramHeader(source)
  // Markdown labels inside a raw graph are part of the graph, even if they
  // contain headings, lists or a literal code fence.
  const raw = dataHeader.test(header?.text ?? '') || /^(?:(?:flowchart(?:-elk)?|graph)(?:[ \t]+(?:TB|TD|BT|RL|LR))?|mindmap|sequenceDiagram|classDiagram(?:-v2)?)[ \t]*(?=;|%%|$)/.test(header?.text ?? '')
  let hasFence = false
  let line = 1
  let counted = 0

  function append(start: number, end: number) {
    const content = source.slice(start, end).trimStart()
    const trimmed = content.trimEnd()
    if (!trimmed) return
    const startOffset = end - content.length
    const code = trimmed.replace(/\r\n?/g, '\n')
    if (!hasFence && !raw && (!header || obviousMarkdownPattern.test(source.slice(header.start)))) return
    line += countBreaks(source.slice(counted, startOffset))
    counted = startOffset
    blocks.push({ title, code, startLine: line, startOffset, endOffset: startOffset + trimmed.length })
  }

  if (raw) {
    append(0, source.length)
    return { blocks }
  }
  for (const match of source.matchAll(boundary)) {
    const [row, marker, info] = match
    if (fence) {
      if (!marker.startsWith(fence.marker) || !/^[ \t]*$/.test(info)) continue
      if (fence.mermaid) append(fence.start, match.index)
      fence = null
    } else if (marker[0] === '#') {
      const heading = info.trimEnd().replace(/(?<=[ \t])#+$/, '').trim()
      if (heading) title = heading
    } else {
      hasFence = true
      fence = { marker, opening: match.index, start: match.index + row.length, mermaid: info.trim().toLowerCase() === 'mermaid' }
    }
  }
  if (!hasFence) {
    title = null
    append(0, source.length)
  }
  if (fence?.mermaid) {
    const line = 1 + countBreaks(source.slice(0, fence.opening))
    return { blocks, open: { line, marker: fence.marker } }
  }
  return { blocks }
}

export function closeFence(source: string, fence: OpenFence) {
  const ending = source.match(/(\r\n?|\n)[^\r\n]*$/)?.[1] ?? '\n'
  return source + (/[\r\n]$/.test(source) ? '' : ending) + fence.marker
}

/** The textarea normalizes CRLF to LF, block offsets refer to the original text. */
export function editedDiagramIndex(source: string, blocks: MermaidBlock[], caret?: number) {
  if (caret === undefined || blocks.length < 2) return -1
  let offset = caret
  for (let i = source.indexOf('\r\n'); i >= 0 && i < offset; i = source.indexOf('\r\n', i + 2)) offset++
  return blocks.findIndex(block => block.startOffset <= offset && offset <= block.endOffset)
}

/** A document has no persistent block IDs. Follow a unique unchanged block when
 * it moves, but never switch to a duplicate just because the user edited one. */
export function retainedDiagramIndex(before: MermaidBlock[], after: MermaidBlock[], index: number) {
  const fallback = Math.min(index, Math.max(0, after.length - 1))
  const current = before[index]
  if (!current || after.length < 2) return fallback
  const matches = (block: MermaidBlock) => block.code === current.code && block.title === current.title
  if (after[index] && matches(after[index])) return index
  function unique(match: (block: MermaidBlock) => boolean) {
    const next = after.findIndex(match)
    if (next < 0 || before.some((block, i) => i !== index && match(block))) return -1
    return after.some((block, i) => i !== next && match(block)) ? -1 : next
  }
  const exact = unique(matches)
  if (exact >= 0) return exact
  const sameTitle = current.title ? unique(block => block.title === current.title) : -1
  if (sameTitle >= 0) return sameTitle
  const sameCode = unique(block => block.code === current.code)
  return sameCode >= 0 ? sameCode : fallback
}
