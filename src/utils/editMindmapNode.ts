import { decodeLabel, encodeLabel, isEscaped } from './mermaidLabel'
import { diagramHeader, memoizeSource } from './mermaidSourceLines'
import { MINDMAP_NOTE_PREFIX, decodeCommentData, decodeNodeAnnotation, encodeCommentData, normalizeNodeAnnotation, type NodeAnnotation } from './nodeAnnotation'
// Read and write from one table. Longer delimiters must be checked first.
const shapes = {
  circle: ['((', '))'], hexagon: ['{{', '}}'], bang: ['))', '(('],
  cloud: [')', '('], rectangle: ['[', ']'], rounded: ['(', ')'],
} as const
const shapeNames = Object.keys(shapes) as (keyof typeof shapes)[]
export type MindmapNodeShape = keyof typeof shapes | 'default' | 'diamond'
export type MindmapNodeIdentifier = number | string | null
export interface MindmapNodeSummary {
  index: number; label: string; depth: number; parentIndex: number | null; subtreeSize: number
}
interface MindmapNodeRange extends MindmapNodeSummary {
  indent: number; indentation: string; shape: MindmapNodeShape
  labelStart: number; labelEnd: number; lineStart: number; fullEnd: number
}
const MINDMAP_HEADER_PATTERN = /^mindmap\b/
const newline = (source: string) => source.match(/\r\n?|\n/)?.[0] ?? '\n'

export function isMindmapSource(source: string): boolean {
  return MINDMAP_HEADER_PATTERN.test(diagramHeader(source)?.text ?? '')
}

/**
 * Mermaid mindmap DOM ids end in `node_N`, where N is the parser's pre-order
 * node index. Accept the complete SVG id as well as a bare `node_N` value.
 */
export function getMindmapNodeIndexFromDomId(nodeDomId: string): number | null {
  const match = nodeDomId.match(/(?:^|-)node_(\d+)$/)
  if (!match) return null
  const index = Number(match[1])
  return Number.isSafeInteger(index) ? index : null
}

export function getMindmapNodeIdFromDomId(svgId: string, nodeDomId: string): string | null {
  if (svgId && !nodeDomId.startsWith(`${svgId}-`)) return null
  const index = getMindmapNodeIndexFromDomId(nodeDomId)
  return index === null ? null : `node_${index}`
}

function nodeAt(source: string, id: MindmapNodeIdentifier) {
  const index = normalizeMindmapNodeIndex(id)
  return index === null ? undefined : mindmapNodes(source)[index]
}

export function getMindmapNodeLabel(source: string, nodeIndex: MindmapNodeIdentifier): string | null {
  return nodeAt(source, nodeIndex)?.label ?? null
}

export function getMindmapNodeStructure(source: string): MindmapNodeSummary[] {
  return mindmapNodes(source).map(({ index, label, depth, parentIndex, subtreeSize }) =>
    ({ index, label, depth, parentIndex, subtreeSize }))
}

export function updateMindmapNodeLabel(source: string, nodeIndex: MindmapNodeIdentifier, nextLabel: string) {
  const node = nodeAt(source, nodeIndex)
  const label = nextLabel.trim()
  if (!node || !label) return null
  const replacement = node.shape === 'default' ? createMindmapDeclaration('default', label) : '"' + encodeLabel(label, true) + '"'
  return source.slice(0, node.labelStart) + replacement + source.slice(node.labelEnd)
}

type Insertion = { source: string; nodeIndex: number } | null

/** Accept both the flowchart-style arguments and the original label-first form. */
export function insertMindmapNode(source: string, shape: MindmapNodeShape, label: string, parentIndex: MindmapNodeIdentifier): Insertion
export function insertMindmapNode(source: string, label: string, parentIndex: MindmapNodeIdentifier, shape?: MindmapNodeShape): Insertion
export function insertMindmapNode(source: string, first: string, second: MindmapNodeIdentifier, third?: MindmapNodeIdentifier): Insertion {
  const shapeFirst = typeof second === 'string' && third !== undefined && !isMindmapNodeShape(third)
  const requested = shapeFirst ? first : third
  const shape = isMindmapNodeShape(requested) ? requested : 'default'
  const label = shapeFirst ? second : first
  const parent = nodeAt(source, shapeFirst ? third : second)
  if (!label.trim() || !parent) return null
  const expanded = restoreBranches(source, mindmapNodes(source), parent)
  if (expanded === null) return null
  const nodes = mindmapNodes(expanded)
  const target = nodes[parent.index]
  return insertAfterSubtree(expanded, nodes, target, childIndent(nodes, target), shape, label)
}

export function insertMindmapSibling(
  source: string, nodeIndex: MindmapNodeIdentifier, label: string, shape: MindmapNodeShape = 'default',
): Insertion {
  const target = nodeAt(source, nodeIndex)
  if (!target?.index || !label.trim() || !isMindmapNodeShape(shape)) return null
  return insertAfterSubtree(source, mindmapNodes(source), target, target.indentation, shape, label)
}

function insertAfterSubtree(
  source: string, nodes: MindmapNodeRange[], target: MindmapNodeRange,
  indentation: string, shape: MindmapNodeShape, label: string,
) {
  const nodeIndex = target.index + target.subtreeSize
  const offset = nodes[nodeIndex]?.lineStart ?? source.length
  const ending = newline(source)
  const line = indentation + createMindmapDeclaration(shape, label)
  const append = offset === source.length && !/[\r\n]$/.test(source)
  const addition = append ? ending + line : line + ending
  return { source: source.slice(0, offset) + addition + source.slice(offset), nodeIndex }
}

export function canMoveMindmapNode(node: MindmapNodeSummary, parentIndex: number): boolean {
  return node.index > 0 && node.parentIndex !== parentIndex &&
    (parentIndex < node.index || parentIndex >= node.index + node.subtreeSize)
}

export function moveMindmapNode(source: string, nodeIndex: MindmapNodeIdentifier, newParentIndex: MindmapNodeIdentifier) {
  let index = normalizeMindmapNodeIndex(nodeIndex)
  const parentIndex = normalizeMindmapNodeIndex(newParentIndex)
  if (index === null || index <= 0 || parentIndex === null) return null
  let nodes = mindmapNodes(source)
  if (!nodes[index] || !nodes[parentIndex] || !canMoveMindmapNode(nodes[index], parentIndex)) return null

  // As with insert, expand the destination first. Rebase the moved index
  // using actual visible nodes, not a count supplied by an imported marker.
  const expanded = restoreBranches(source, nodes, nodes[parentIndex])
  if (expanded === null) return null
  if (expanded !== source) {
    const previousCount = nodes.length
    source = expanded
    nodes = mindmapNodes(source)
    if (parentIndex < index) index += nodes.length - previousCount
  }
  const target = nodes[index]
  const parent = nodes[parentIndex]
  if (!target || !parent || !canMoveMindmapNode(target, parentIndex)) return null

  const removalEnd = nodes[index + target.subtreeSize]?.lineStart ?? source.length
  const originalInsertionOffset = nodes[parentIndex + parent.subtreeSize]?.lineStart ?? source.length
  const block = source.slice(target.lineStart, removalEnd)
  let movedBlock = reindentBlock(block, target.indentation, childIndent(nodes, parent))
  const withoutTarget = source.slice(0, target.lineStart) + source.slice(removalEnd)
  const insertionOffset = originalInsertionOffset > target.lineStart
    ? originalInsertionOffset - (removalEnd - target.lineStart) : originalInsertionOffset
  const ending = newline(source)
  let before = withoutTarget.slice(0, insertionOffset)
  const after = withoutTarget.slice(insertionOffset)
  if (before && !/[\r\n]$/.test(before)) before += ending
  if (!after && !/[\r\n]$/.test(source)) movedBlock = movedBlock.replace(/(?:\r\n?|\n)$/, '')
  else if (!/[\r\n]$/.test(movedBlock)) movedBlock += ending
  return before + movedBlock + after
}

/** Reorder a complete branch before a sibling; hierarchy and node text stay intact. */
export function reorderMindmapNode(source: string, nodeIndex: MindmapNodeIdentifier, beforeIndex: MindmapNodeIdentifier): string | null {
  const index = normalizeMindmapNodeIndex(nodeIndex)
  const before = normalizeMindmapNodeIndex(beforeIndex)
  if (!isMindmapSource(source) || index === null || before === null || index <= 0 || before <= 0) return null
  const nodes = mindmapNodes(source)
  return reorderBranch(source, nodes, index, before)
}

function reorderBranch(source: string, nodes: MindmapNodeRange[], index: number, before: number) {
  if (!nodes[index] || !nodes[before] || nodes[index].parentIndex !== nodes[before].parentIndex) return null
  if (index === before) return source
  const start = nodes[index].lineStart
  const end = nodes[index + nodes[index].subtreeSize]?.lineStart ?? source.length
  const insertion = nodes[before].lineStart
  if (end === insertion) return source
  const ending = newline(source)
  let block = source.slice(start, end)
  const remainder = source.slice(0, start) + source.slice(end)
  const offset = insertion > start ? insertion - (end - start) : insertion
  if (!/(?:\r\n|\r|\n)$/.test(block)) block += ending
  let result = remainder.slice(0, offset) + block + remainder.slice(offset)
  if (!/(?:\r\n|\r|\n)$/.test(source)) result = result.replace(/(?:\r\n|\r|\n)$/, '')
  return result
}

export function shiftMindmapNode(source: string, nodeIndex: MindmapNodeIdentifier, direction: -1 | 1): string | null {
  const index = normalizeMindmapNodeIndex(nodeIndex)
  if (index === null || index <= 0) return null
  const nodes = mindmapNodes(source)
  const neighbor = mindmapSibling(nodes, index, direction)
  if (!neighbor) return null
  return direction === -1
    ? reorderBranch(source, nodes, index, neighbor.index)
    : reorderBranch(source, nodes, neighbor.index, index)
}

export function mindmapSibling(nodes: MindmapNodeSummary[], index: number, direction: -1 | 1) {
  const node = nodes[index]
  if (!node || !index) return
  let other = direction === 1 ? index + node.subtreeSize : index - 1
  if (direction === -1) {
    while (nodes[other]?.depth > node.depth) other = nodes[other].parentIndex!
  }
  if (other > 0 && nodes[other]?.parentIndex === node.parentIndex) return nodes[other]
}

function readMarker<T>(
  source: string, target: MindmapNodeRange, next: MindmapNodeRange | undefined,
  prefix: string, decode: (data: string) => T | null,
) {
  const tail = source.slice(target.fullEnd, next?.lineStart ?? source.length)
  if (!tail.includes(prefix)) return null
  for (const match of tail.matchAll(/[^\r\n]+/g)) {
    const text = match[0].trim()
    if (!text.startsWith(prefix)) continue
    const value = decode(text.slice(prefix.length))
    const start = target.fullEnd + match.index!
    if (value) return { value, start, end: start + match[0].length }
  }
  return null
}
function findMindmapAnnotation(source: string, target: MindmapNodeRange, next?: MindmapNodeRange) {
  return readMarker(source, target, next, MINDMAP_NOTE_PREFIX, decodeNodeAnnotation)
}
export function mindmapAnnotations(source: string) {
  if (!source.includes(MINDMAP_NOTE_PREFIX)) return []
  const nodes = mindmapNodes(source)
  return nodes.flatMap((node, i) => {
    const item = findMindmapAnnotation(source, node, nodes[i + 1])
    return item ? [{ index: i, label: node.label, annotation: item.value }] : []
  })
}
export function readMindmapNodeAnnotation(source: string, nodeIndex: MindmapNodeIdentifier): NodeAnnotation | null {
  const index = normalizeMindmapNodeIndex(nodeIndex)
  if (index === null) return null
  const nodes = mindmapNodes(source)
  return nodes[index] ? findMindmapAnnotation(source, nodes[index], nodes[index + 1])?.value ?? null : null
}
export function updateMindmapNodeAnnotation(source: string, nodeIndex: MindmapNodeIdentifier, value: NodeAnnotation): string | null {
  const index = normalizeMindmapNodeIndex(nodeIndex)
  return index === null ? null : updateMindmapNodeAnnotations(source, new Map([[index, value]]))
}

// All offsets refer to the original text, including the line break after a node.
// A model can reorder branches, so apply notes in the destination's order.
export function updateMindmapNodeAnnotations(source: string, notes: ReadonlyMap<number, NodeAnnotation>) {
  const nodes = mindmapNodes(source)
  const ending = newline(source)
  const parts = []
  let cursor = 0
  for (const [index, value] of [...notes].sort(([a], [b]) => a - b)) {
    const target = nodes[index]
    if (!target) return null
    const annotation = normalizeNodeAnnotation(value)
    const existing = findMindmapAnnotation(source, target, nodes[index + 1])
    let start = existing?.start ?? target.fullEnd
    let marker = ''
    if (annotation.note || annotation.url) {
      marker = childIndent(nodes, target) + MINDMAP_NOTE_PREFIX + encodeCommentData(annotation)
      if (!existing) {
        const ended = source.endsWith(ending, start)
        marker = (ended ? '' : ending) + marker + (ended || start < source.length ? ending : '')
      }
    } else if (existing) {
      start -= source.endsWith('\r\n', start) ? 2 : 1
    }
    parts.push(source.slice(cursor, start), marker)
    cursor = existing?.end ?? target.fullEnd
  }
  return parts.join('') + source.slice(cursor)
}

const FOLD_PREFIX = '%% mermaid-image-studio:fold:v1 '
interface FoldedBranch { version: 1; indent: string; source: string; count: number }

const MAX_BRANCH_BYTES = 5 * 1024 * 1024
export function decodeFoldedBranch(data: string): FoldedBranch | null {
  try {
    const value = decodeCommentData(data, MAX_BRANCH_BYTES) as FoldedBranch
    if (value.version !== 1 || typeof value.source !== 'string' || !value.source ||
        typeof value.indent !== 'string' || !/^[ \t]*$/.test(value.indent) ||
        !Number.isSafeInteger(value.count) || value.count < 1) return null
    return value
  } catch { return null }
}
function findFoldedBranch(source: string, target: MindmapNodeRange, next?: MindmapNodeRange) {
  return readMarker(source, target, next, FOLD_PREFIX, data => {
    try {
      const value = decodeFoldedBranch(data)
      if (!value) return null
      // An imported count can be stale. Only the restored descendants can
      // determine how far the next visible node (and keyboard focus) moves.
      const restored = reindentBlock(value.source, value.indent, target.indentation)
      let count = 0
      for (const line of mindmapLines(restored, true)) {
        if (!line.isNode) continue
        if (line.indent <= target.indent) return null
        count++
      }
      return count ? { restored, count } : null
    } catch { return null }
  })
}

export function getMindmapFoldedCounts(source: string): Map<number, number> {
  const counts = new Map<number, number>()
  if (!source.includes(FOLD_PREFIX)) return counts
  const nodes = mindmapNodes(source)
  for (const node of nodes) {
    const branch = findFoldedBranch(source, node, nodes[node.index + 1])
    if (branch) counts.set(node.index, branch.value.count)
  }
  return counts
}

/** Restore disjoint markers together. Only nested folds need another pass. */
function restoreBranches(source: string, nodes: MindmapNodeRange[], only?: MindmapNodeRange) {
  if (!source.includes(FOLD_PREFIX)) return source
  let cursor = 0
  let result = ''
  for (const target of only ? [only] : nodes) {
    const folded = findFoldedBranch(source, target, nodes[target.index + 1])
    if (!folded) continue
    const { start, end, value: { restored } } = folded
    const hasEnding = source[end] === '\n' || source[end] === '\r'
    // Preserve the original payload's line endings unless the marker moved
    // to or from the very last line of an unterminated document.
    const withEnding = /[\r\n]$/.test(restored)
    result += source.slice(cursor, start) + (hasEnding ? restored : restored.replace(/(?:\r\n?|\n)$/, ''))
    cursor = end
    if (hasEnding && withEnding) cursor += source.startsWith('\r\n', end) ? 2 : 1
    if (result.length > MAX_BRANCH_BYTES) return null
  }
  return cursor ? result + source.slice(cursor) : source
}

export function expandAllMindmapBranches(source: string): string | null {
  for (let depth = 0; depth < 1000 && source.includes(FOLD_PREFIX); depth++) {
    const next = restoreBranches(source, mindmapNodes(source))
    if (next === source) return source
    if (next === null || next.length > MAX_BRANCH_BYTES) return null
    source = next
  }
  return source
}

export function getMindmapFoldedCount(source: string, nodeIndex: MindmapNodeIdentifier): number {
  const index = normalizeMindmapNodeIndex(nodeIndex)
  if (index === null) return 0
  const nodes = mindmapNodes(source)
  const target = nodes[index]
  return target ? findFoldedBranch(source, target, nodes[index + 1])?.value.count ?? 0 : 0
}

/** Store hidden branches in Mermaid comments; rendering/export uses the visible source. */
export function toggleMindmapBranch(source: string, nodeIndex: MindmapNodeIdentifier): string | null {
  const index = normalizeMindmapNodeIndex(nodeIndex)
  if (!isMindmapSource(source) || index === null) return null
  const nodes = mindmapNodes(source)
  const target = nodes[index]
  if (!target) return null
  const expanded = restoreBranches(source, nodes, target)
  if (expanded !== source) return expanded
  const ending = newline(source)
  const count = target.subtreeSize - 1
  if (count <= 0) return null
  const start = nodes[index + 1].lineStart
  const end = nodes[index + target.subtreeSize]?.lineStart ?? source.length
  const subtree = source.slice(start, end)
  const value: FoldedBranch = { version: 1, indent: target.indentation, source: subtree, count }
  const data = encodeCommentData(value)
  if (data.length > Math.floor(MAX_BRANCH_BYTES / 3) * 4) return null
  const marker = `${childIndent(nodes, target)}${FOLD_PREFIX}${data}`
  const hasEnding = /(?:\r\n|\r|\n)$/.test(subtree)
  return source.slice(0, start) + marker + (hasEnding ? ending : '') + source.slice(end)
}

export function deleteMindmapNode(source: string, nodeIndex: MindmapNodeIdentifier): string | null {
  return deleteMindmapNodes(source, [nodeIndex])
}

/** Select by original preorder index. Descendants of a removed node are
 * already covered, but comments at an outer indentation must survive. */
export function deleteMindmapNodes(source: string, nodeIndices: MindmapNodeIdentifier[]): string | null {
  const selected = new Set(nodeIndices.map(normalizeMindmapNodeIndex))
  if (!selected.size || selected.has(null) || selected.has(0)) return null

  let result = ''
  let cursor = 0
  let removedIndent = Infinity
  let index = 0
  for (const line of mindmapLines(source)) {
    if (line.isNode) {
      const remove = selected.delete(index++)
      if (line.indent <= removedIndent) removedIndent = remove ? line.indent : Infinity
    } else if (line.content && line.indent <= removedIndent) continue
    if (removedIndent === Infinity) continue
    result += source.slice(cursor, line.start)
    cursor = line.fullEnd
  }
  if (selected.size) return null
  result += source.slice(cursor)
  return cursor === source.length && !/[\r\n]$/.test(source) ? result.replace(/(?:\r\n?|\n)$/, '') : result
}

function* mindmapLines(source: string, subtree = false) {
  const header = subtree ? null : diagramHeader(source)
  if (!subtree && (!header || !MINDMAP_HEADER_PATTERN.test(header.text))) return
  const lines = /([ \t]*)([^\r\n]*)(?:\r\n?|\n|$)/g
  lines.lastIndex = header?.end ?? 0
  for (const match of source.matchAll(lines)) {
    if (!match[0]) break
    const [, indentation, raw] = match
    const content = raw.trimEnd()
    const isNode = !!content && !/^(?:%%|::icon\(|:::)/i.test(content)
    yield { content, isNode, indentation, indent: indentation.replace(/\t/g, '  ').length,
      start: match.index!, fullEnd: match.index! + match[0].length }
  }
}

const mindmapNodes = memoizeSource((source: string) => {
  const nodes: MindmapNodeRange[] = []
  const ancestors: MindmapNodeRange[] = []
  for (const line of mindmapLines(source)) {
    if (!line.isNode) continue
    const { indent, indentation } = line
    while (ancestors.length && ancestors[ancestors.length - 1].indent >= indent) {
      const finished = ancestors.pop()!
      finished.subtreeSize = nodes.length - finished.index
    }
    const content = line.content.slice(0, findDecorationStart(line.content)).trimEnd()
    const parsed = parseNodeContent(content)
    const offset = line.start + indentation.length
    const node = {
      index: nodes.length, depth: ancestors.length, subtreeSize: 1,
      parentIndex: ancestors.at(-1)?.index ?? null,
      label: decodeLabel(content.slice(parsed.labelStart, parsed.labelEnd)),
      labelStart: offset + parsed.labelStart, labelEnd: offset + parsed.labelEnd,
      lineStart: line.start, fullEnd: line.fullEnd, indent, indentation, shape: parsed.shape,
    }
    nodes.push(node)
    ancestors.push(node)
  }
  for (const ancestor of ancestors) ancestor.subtreeSize = nodes.length - ancestor.index
  return nodes
})

export function findMindmapNodeRanges(source: string): MindmapNodeRange[] {
  return mindmapNodes(source).map(node => ({ ...node }))
}

function reindentBlock(block: string, from: string, to: string): string {
  if (from === to) return block
  return block.replace(/(^|\r\n|\r|\n)([^\r\n]*)/g, (line, ending: string, text: string) => {
    if (!text.trim() || !text.startsWith(from)) return line
    return ending + to + text.slice(from.length)
  })
}

function parseNodeContent(content: string): Pick<MindmapNodeRange, 'labelStart' | 'labelEnd' | 'shape'> {
  for (const shape of shapeNames) {
    const [open, close] = shapes[shape]
    const start = content.indexOf(open)
    // The optional id may contain spaces and Unicode but no other delimiter.
    if (start < 0 || /[()[\]{}]/.test(content.slice(0, start))) continue
    const labelStart = start + open.length
    const labelEnd = outsideQuotes(content, labelStart, i => content.startsWith(close, i))
    if (labelEnd + close.length === content.length) return { labelStart, labelEnd, shape }
  }
  return { labelStart: Math.max(0, content.search(/\S/)), labelEnd: content.length, shape: 'default' }
}

function outsideQuotes(content: string, start: number, found: (index: number) => boolean) {
  let quoted = false
  for (let i = start; i < content.length; i++) {
    if (content[i] === '"' && !isEscaped(content, i)) quoted = !quoted
    if (!quoted && found(i)) return i
  }
  return content.length
}

function findDecorationStart(content: string): number {
  if (!content.includes('::')) return content.length
  return outsideQuotes(content, 0, i => content.startsWith(':::', i) || content.slice(i, i + 7).toLowerCase() === '::icon(')
}

function childIndent(nodes: MindmapNodeRange[], parent: MindmapNodeRange): string {
  let unit = ''
  for (let i = parent.index + 1; i < nodes.length; i++) {
    const node = nodes[i]
    if (node.indent <= parent.indent) continue
    const extra = node.indentation.slice(parent.indentation.length)
    if (extra && (!unit || extra.length < unit.length)) unit = extra
    if (unit.length === 1) break
  }
  return parent.indentation + (unit || (parent.indentation.includes('\t') ? '\t' : '  '))
}

function createMindmapDeclaration(shape: MindmapNodeShape, text: string): string {
  const label = text.trim()
  const encoded = encodeLabel(label, true)
  if (shape === 'default' && !/[()[\]{}]|^%%|::(?:icon\(|:)/i.test(label)) return encoded
  const key = shape === 'default' ? 'rectangle' : shape === 'diamond' ? 'hexagon' : shape
  const [open, close] = shapes[key]
  return open + '"' + encoded + '"' + close
}

function isMindmapNodeShape(value: unknown): value is MindmapNodeShape {
  return typeof value === 'string' && (value === 'default' || value === 'diamond' || Object.hasOwn(shapes, value))
}

function normalizeMindmapNodeIndex(value: MindmapNodeIdentifier): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null
  if (typeof value !== 'string') return null
  const match = value.match(/^(?:node_)?(\d+)$/)
  if (!match) return null
  const index = Number(match[1])
  return Number.isSafeInteger(index) ? index : null
}
