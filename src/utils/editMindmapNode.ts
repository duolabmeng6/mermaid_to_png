import { decodeLabel, encodeLabel, isEscaped } from './mermaidLabel'
import { diagramHeader } from './mermaidSourceLines'
import { MINDMAP_NOTE_PREFIX, decodeCommentData, decodeNodeAnnotation, encodeCommentData, normalizeNodeAnnotation, type NodeAnnotation } from './nodeAnnotation'
export type MindmapNodeShape =
  | 'default'
  | 'rectangle'
  | 'rounded'
  | 'circle'
  | 'cloud'
  | 'bang'
  | 'hexagon'
  | 'diamond'

export type MindmapNodeIdentifier = number | string | null

interface MindmapNodeShapePair {
  open: string
  close: string
  type: MindmapNodeShape
}

interface MindmapNodeRange extends MindmapNodeSummary {
  indent: number
  labelStart: number
  labelEnd: number
  lineStart: number
  fullEnd: number
  indentation: string
  shape: MindmapNodeShape
}

export interface MindmapNodeSummary {
  index: number
  label: string
  depth: number
  parentIndex: number | null
  subtreeSize: number
}

const MINDMAP_HEADER_PATTERN = /^mindmap\b/

// Mermaid's mindmap parser accepts these delimiters. The longer tokens must be
// checked first so `((...))` is not mistaken for a rounded node.
const NODE_SHAPES: MindmapNodeShapePair[] = [
  { open: '((', close: '))', type: 'circle' },
  { open: '{{', close: '}}', type: 'hexagon' },
  { open: '))', close: '((', type: 'bang' },
  { open: ')', close: '(', type: 'cloud' },
  { open: '[', close: ']', type: 'rectangle' },
  { open: '(', close: ')', type: 'rounded' },
]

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

export function getMindmapNodeIdFromDomId(
  svgId: string,
  nodeDomId: string,
): string | null {
  if (svgId && !nodeDomId.startsWith(`${svgId}-`)) return null
  const index = getMindmapNodeIndexFromDomId(nodeDomId)
  return index === null ? null : `node_${index}`
}

export function getMindmapNodeLabel(
  source: string,
  nodeIndex: MindmapNodeIdentifier,
): string | null {
  const index = normalizeMindmapNodeIndex(nodeIndex)
  return index === null ? null : (findMindmapNodeRanges(source)[index]?.label ?? null)
}

export function getMindmapNodeStructure(source: string): MindmapNodeSummary[] {
  return findMindmapNodeRanges(source).map(({ index, label, depth, parentIndex, subtreeSize }) =>
    ({ index, label, depth, parentIndex, subtreeSize }))
}

export function updateMindmapNodeLabel(
  source: string,
  nodeIndex: MindmapNodeIdentifier,
  nextLabel: string,
): string | null {
  const normalizedLabel = nextLabel.trim()
  if (!normalizedLabel) return null
  const index = normalizeMindmapNodeIndex(nodeIndex)
  const node = index === null ? undefined : findMindmapNodeRanges(source)[index]
  if (!node) return null

  const encodedLabel = encodeLabel(normalizedLabel, true)
  const replacement =
    node.shape === 'default'
      ? createMindmapDeclaration('default', normalizedLabel)
      : `"${encodedLabel}"`
  return source.slice(0, node.labelStart) + replacement + source.slice(node.labelEnd)
}

/**
 * Insert one child at the end of a parent's existing subtree. Both argument
 * orders are accepted to keep this helper convenient beside the flowchart API:
 * `(source, shape, label, parentIndex)` and `(source, label, parentIndex, shape)`.
 */
export function insertMindmapNode(
  source: string,
  shape: MindmapNodeShape,
  label: string,
  parentIndex: MindmapNodeIdentifier,
): { source: string; nodeIndex: number } | null
export function insertMindmapNode(
  source: string,
  label: string,
  parentIndex: MindmapNodeIdentifier,
  shape?: MindmapNodeShape,
): { source: string; nodeIndex: number } | null
export function insertMindmapNode(
  source: string,
  shapeOrLabel: MindmapNodeShape | string,
  labelOrParent: string | MindmapNodeIdentifier,
  parentOrShape?: MindmapNodeIdentifier | MindmapNodeShape,
): { source: string; nodeIndex: number } | null {
  let shape: MindmapNodeShape
  let label: string
  let parentIndex: MindmapNodeIdentifier

  if (typeof labelOrParent !== 'string' || parentOrShape === undefined || isMindmapNodeShape(parentOrShape)) {
    label = shapeOrLabel
    parentIndex = labelOrParent
    shape = isMindmapNodeShape(parentOrShape) ? parentOrShape : 'default'
  } else {
    shape = isMindmapNodeShape(shapeOrLabel) ? shapeOrLabel : 'default'
    label = labelOrParent
    parentIndex = parentOrShape ?? null
  }

  const normalizedParentIndex = normalizeMindmapNodeIndex(parentIndex)
  if (!isMindmapSource(source) || !label.trim() || normalizedParentIndex === null) {
    return null
  }

  let nodes = findMindmapNodeRanges(source)
  let parent = nodes[normalizedParentIndex]
  if (!parent) return null
  const expanded = restoreBranches(source, nodes, parent)
  if (expanded === null) return null
  if (expanded !== source) {
    source = expanded
    nodes = findMindmapNodeRanges(source)
    parent = nodes[normalizedParentIndex]
  }
  return insertAfterSubtree(source, nodes, parent, parent.indentation + inferIndentUnit(nodes, parent), shape, label)
}

export function insertMindmapSibling(
  source: string,
  nodeIndex: MindmapNodeIdentifier,
  label: string,
  shape: MindmapNodeShape = 'default',
): { source: string; nodeIndex: number } | null {
  const index = normalizeMindmapNodeIndex(nodeIndex)
  if (!isMindmapSource(source) || index === null || index <= 0 || !label.trim()) return null

  const nodes = findMindmapNodeRanges(source)
  const target = nodes[index]
  if (!target || !isMindmapNodeShape(shape)) return null

  return insertAfterSubtree(source, nodes, target, target.indentation, shape, label)
}

function insertAfterSubtree(
  source: string, nodes: MindmapNodeRange[], target: MindmapNodeRange,
  indentation: string, shape: MindmapNodeShape, label: string,
) {
  const nodeIndex = target.index + target.subtreeSize
  const offset = nodes[nodeIndex]?.lineStart ?? source.length
  const ending = source.match(/\r\n|\r|\n/)?.[0] ?? '\n'
  const line = indentation + createMindmapDeclaration(shape, label)
  const append = offset === source.length && !/[\r\n]$/.test(source)
  const addition = append ? ending + line : line + ending
  return { source: source.slice(0, offset) + addition + source.slice(offset), nodeIndex }
}

export function canMoveMindmapNode(node: MindmapNodeSummary, parentIndex: number): boolean {
  return node.index > 0 && node.parentIndex !== parentIndex &&
    (parentIndex < node.index || parentIndex >= node.index + node.subtreeSize)
}

export function moveMindmapNode(
  source: string,
  nodeIndex: MindmapNodeIdentifier,
  newParentIndex: MindmapNodeIdentifier,
): string | null {
  let index = normalizeMindmapNodeIndex(nodeIndex)
  const parentIndex = normalizeMindmapNodeIndex(newParentIndex)
  if (index === null || index <= 0 || parentIndex === null) return null
  let nodes = findMindmapNodeRanges(source)
  if (!nodes[index] || !nodes[parentIndex] || !canMoveMindmapNode(nodes[index], parentIndex)) return null

  // As with insert, expand the destination first. Rebase the moved index
  // using actual visible nodes, not a count supplied by an imported marker.
  const expanded = restoreBranches(source, nodes, nodes[parentIndex])
  if (expanded === null) return null
  if (expanded !== source) {
    const previousCount = nodes.length
    source = expanded
    nodes = findMindmapNodeRanges(source)
    if (parentIndex < index) index += nodes.length - previousCount
  }
  const target = nodes[index]
  const parent = nodes[parentIndex]
  if (!target || !parent || !canMoveMindmapNode(target, parentIndex)) return null

  const removalEnd = nodes[index + target.subtreeSize]?.lineStart ?? source.length
  const originalInsertionOffset = nodes[parentIndex + parent.subtreeSize]?.lineStart ?? source.length
  const block = source.slice(target.lineStart, removalEnd)
  const desiredIndentation = `${parent.indentation}${inferIndentUnit(nodes, parent)}`
  let movedBlock = reindentBlock(block, target.indentation, desiredIndentation)
  const withoutTarget = source.slice(0, target.lineStart) + source.slice(removalEnd)
  const insertionOffset =
    originalInsertionOffset > target.lineStart
      ? originalInsertionOffset - (removalEnd - target.lineStart)
      : originalInsertionOffset
  const lineEnding = source.match(/\r\n|\r|\n/)?.[0] ?? '\n'
  const hadTrailingEnding = /(?:\r\n|\r|\n)$/.test(source)
  let before = withoutTarget.slice(0, insertionOffset)
  const after = withoutTarget.slice(insertionOffset)

  if (before && !/(?:\r\n|\r|\n)$/.test(before)) before += lineEnding
  if (after && !/(?:\r\n|\r|\n)$/.test(movedBlock)) movedBlock += lineEnding
  if (!after) {
    if (hadTrailingEnding && !/(?:\r\n|\r|\n)$/.test(movedBlock)) movedBlock += lineEnding
    if (!hadTrailingEnding) movedBlock = movedBlock.replace(/(?:\r\n|\r|\n)$/, '')
  }
  return before + movedBlock + after
}

/** Reorder a complete branch before a sibling; hierarchy and node text stay intact. */
export function reorderMindmapNode(source: string, nodeIndex: MindmapNodeIdentifier, beforeIndex: MindmapNodeIdentifier): string | null {
  const index = normalizeMindmapNodeIndex(nodeIndex)
  const before = normalizeMindmapNodeIndex(beforeIndex)
  if (!isMindmapSource(source) || index === null || before === null || index <= 0 || before <= 0) return null
  const nodes = findMindmapNodeRanges(source)
  return reorderBranch(source, nodes, index, before)
}

function reorderBranch(source: string, nodes: MindmapNodeRange[], index: number, before: number) {
  if (!nodes[index] || !nodes[before] || nodes[index].parentIndex !== nodes[before].parentIndex) return null
  if (index === before) return source
  const start = nodes[index].lineStart
  const end = nodes[index + nodes[index].subtreeSize]?.lineStart ?? source.length
  const insertion = nodes[before].lineStart
  if (end === insertion) return source
  const ending = source.match(/\r\n|\r|\n/)?.[0] ?? '\n'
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
  const nodes = findMindmapNodeRanges(source)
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
  const nodes = findMindmapNodeRanges(source)
  return nodes.flatMap((node, i) => {
    const item = findMindmapAnnotation(source, node, nodes[i + 1])
    return item ? [{ index: i, label: node.label, annotation: item.value }] : []
  })
}
export function readMindmapNodeAnnotation(source: string, nodeIndex: MindmapNodeIdentifier): NodeAnnotation | null {
  const index = normalizeMindmapNodeIndex(nodeIndex)
  if (index === null) return null
  const nodes = findMindmapNodeRanges(source)
  return nodes[index] ? findMindmapAnnotation(source, nodes[index], nodes[index + 1])?.value ?? null : null
}
export function updateMindmapNodeAnnotation(source: string, nodeIndex: MindmapNodeIdentifier, value: NodeAnnotation): string | null {
  const index = normalizeMindmapNodeIndex(nodeIndex)
  if (!isMindmapSource(source) || index === null) return null
  const nodes = findMindmapNodeRanges(source)
  const target = nodes[index]
  if (!target) return null
  const annotation = normalizeNodeAnnotation(value)
  const existing = findMindmapAnnotation(source, target, nodes[index + 1])
  const ending = source.match(/\r\n|\r|\n/)?.[0] ?? '\n'
  const marker = `${target.indentation}${inferIndentUnit(nodes, target)}${MINDMAP_NOTE_PREFIX}${encodeCommentData(annotation)}`
  if (existing) {
    if (!annotation.note && !annotation.url) {
      const previousEnding = source.slice(0, existing.start).match(/(?:\r\n|\r|\n)$/)?.[0].length ?? 0
      return source.slice(0, existing.start - previousEnding) + source.slice(existing.end)
    }
    return source.slice(0, existing.start) + marker + source.slice(existing.end)
  }
  if (!annotation.note && !annotation.url) return source
  const before = source.slice(0, target.fullEnd)
  const after = source.slice(target.fullEnd)
  return before + (before.endsWith(ending) ? '' : ending) + marker + (after || before.endsWith(ending) ? ending : '') + after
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
  const nodes = findMindmapNodeRanges(source)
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
    const next = restoreBranches(source, findMindmapNodeRanges(source))
    if (next === source) return source
    if (next === null || next.length > MAX_BRANCH_BYTES) return null
    source = next
  }
  return source
}

export function getMindmapFoldedCount(source: string, nodeIndex: MindmapNodeIdentifier): number {
  const index = normalizeMindmapNodeIndex(nodeIndex)
  if (index === null) return 0
  const nodes = findMindmapNodeRanges(source)
  const target = nodes[index]
  return target ? findFoldedBranch(source, target, nodes[index + 1])?.value.count ?? 0 : 0
}

/** Store hidden branches in Mermaid comments; rendering/export uses the visible source. */
export function toggleMindmapBranch(source: string, nodeIndex: MindmapNodeIdentifier): string | null {
  const index = normalizeMindmapNodeIndex(nodeIndex)
  if (!isMindmapSource(source) || index === null) return null
  const nodes = findMindmapNodeRanges(source)
  const target = nodes[index]
  if (!target) return null
  const expanded = restoreBranches(source, nodes, target)
  if (expanded !== source) return expanded
  const ending = source.match(/\r\n?|\n/)?.[0] ?? '\n'
  const count = target.subtreeSize - 1
  if (count <= 0) return null
  const start = nodes[index + 1].lineStart
  const end = nodes[index + target.subtreeSize]?.lineStart ?? source.length
  const subtree = source.slice(start, end)
  const value: FoldedBranch = { version: 1, indent: target.indentation, source: subtree, count }
  const data = encodeCommentData(value)
  if (data.length > Math.floor(MAX_BRANCH_BYTES / 3) * 4) return null
  const marker = `${target.indentation}${inferIndentUnit(nodes, target)}${FOLD_PREFIX}${data}`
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

function findMindmapNodeRanges(source: string): MindmapNodeRange[] {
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
}

function reindentBlock(block: string, from: string, to: string): string {
  if (from === to) return block
  return block.replace(/(^|\r\n|\r|\n)([^\r\n]*)/g, (line, ending: string, text: string) => {
    if (!text.trim() || !text.startsWith(from)) return line
    return ending + to + text.slice(from.length)
  })
}

function parseNodeContent(content: string): {
  labelStart: number
  labelEnd: number
  shape: MindmapNodeShape
} {
  for (const shape of NODE_SHAPES) {
    const openStart = findExplicitShapeStart(content, shape)
    if (openStart === null) continue
    const closeStart = findClosingToken(content, openStart + shape.open.length, shape)
    if (closeStart < 0) continue
    const suffix = content.slice(closeStart + shape.close.length)
    if (suffix.trim()) continue
    const rawLabelStart = openStart + shape.open.length
    const rawLabelEnd = closeStart
    return {
      labelStart: rawLabelStart,
      labelEnd: rawLabelEnd,
      shape: shape.type,
    }
  }

  const start = content.search(/\S/)
  return {
    labelStart: Math.max(0, start),
    labelEnd: content.length,
    shape: 'default',
  }
}

function findExplicitShapeStart(content: string, shape: MindmapNodeShapePair): number | null {
  const openStart = content.indexOf(shape.open)
  if (openStart < 0) return null

  // Mermaid accepts Unicode and spaces in the optional node id before a
  // shape. The prefix itself cannot contain another shape delimiter.
  const prefix = content.slice(0, openStart)
  return prefix && /[()[\]{}]/.test(prefix) ? null : openStart
}

function findClosingToken(
  source: string,
  start: number,
  shape: MindmapNodeShapePair,
): number {
  let quoted = false
  for (let index = start; index <= source.length - shape.close.length; index += 1) {
    if (source[index] === '"' && !isEscaped(source, index)) quoted = !quoted
    if (!quoted && source.startsWith(shape.close, index)) return index
  }
  return -1
}

function findDecorationStart(content: string): number {
  if (!content.includes('::')) return content.length
  let quoted = false
  for (let index = 0; index < content.length; index += 1) {
    if (content[index] === '"' && !isEscaped(content, index)) quoted = !quoted
    if (quoted) continue
    if (
      content.slice(index, index + '::icon('.length).toLowerCase() === '::icon(' ||
      content.startsWith(':::', index)
    ) {
      return index
    }
  }
  return content.length
}

function inferIndentUnit(nodes: MindmapNodeRange[], parent: MindmapNodeRange): string {
  let unit = ''
  for (let i = parent.index + 1; i < nodes.length; i++) {
    const node = nodes[i]
    if (node.indent <= parent.indent) continue
    const extra = node.indentation.slice(parent.indentation.length)
    if (extra && (!unit || extra.length < unit.length)) unit = extra
    if (unit.length === 1) break
  }
  if (unit) return unit
  if (parent.indentation.includes('\t')) return '\t'
  return '  '
}

function createMindmapDeclaration(shape: MindmapNodeShape, label: string): string {
  const normalizedLabel = label.trim()
  const encoded = encodeLabel(normalizedLabel, true)
  switch (shape) {
    case 'rectangle':
      return `["${encoded}"]`
    case 'rounded':
      return `("${encoded}")`
    case 'circle':
      return `(("${encoded}"))`
    case 'cloud':
      return `)"${encoded}"(`
    case 'bang':
      return `))"${encoded}"((`
    case 'hexagon':
    case 'diamond':
      return `{{"${encoded}"}}`
    case 'default':
    default:
      return needsProtectedMindmapLabel(normalizedLabel) ? `["${encoded}"]` : encoded
  }
}

function needsProtectedMindmapLabel(label: string): boolean {
  return (
    /[()[\]{}]/.test(label) ||
    /^%%/.test(label) ||
    /::(?:icon\(|:)/i.test(label)
  )
}

function isMindmapNodeShape(value: unknown): value is MindmapNodeShape {
  return (
    value === 'default' ||
    value === 'rectangle' ||
    value === 'rounded' ||
    value === 'circle' ||
    value === 'cloud' ||
    value === 'bang' ||
    value === 'hexagon' ||
    value === 'diamond'
  )
}

function normalizeMindmapNodeIndex(value: MindmapNodeIdentifier): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null
  if (typeof value !== 'string') return null
  const match = value.match(/^(?:node_)?(\d+)$/)
  if (!match) return null
  const index = Number(match[1])
  return Number.isSafeInteger(index) ? index : null
}

export function mindmapSourceOffset(source: string, id: string) {
  const index = normalizeMindmapNodeIndex(id)
  return index === null ? undefined : findMindmapNodeRanges(source)[index]?.lineStart
}
