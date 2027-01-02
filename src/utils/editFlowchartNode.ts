import { decodeLabel, encodeLabel, isEscaped } from './mermaidLabel'
import { preserveLineEndings } from './editorInteraction'
import { diagramHeader, indexUnique, isEditableFlowchartNodeId, memoizeSource, scanMermaidSourceLines, type MermaidSourceLine } from './mermaidSourceLines'
import { removeFlowchartNodeAnnotation } from './nodeAnnotation'
import type { MermaidBlock } from './extractMermaidBlocks'

interface Range { start: number; end: number }
interface NodeLabelRange extends Range { label: string; kind: 'replace' | 'bare' | 'metadata-insert' }
interface NodeShape { open: string; close: string; alternate?: string }

export type FlowchartNodeShape = 'rectangle' | 'rounded' | 'diamond' | 'circle'

export interface FlowchartEdge {
  fromNodeId: string
  toNodeId: string
  occurrence?: number
  parallelCount?: number
  renderedCount?: number
}

const NODE_SHAPES: NodeShape[] = [
  { open: '(((', close: ')))' },
  { open: '[[', close: ']]' },
  { open: '[(', close: ')]' },
  { open: '([', close: '])' },
  { open: '((', close: '))' },
  { open: '{{', close: '}}' },
  { open: '[/', close: '/]', alternate: '\\]' },
  { open: '[\\', close: '\\]', alternate: '/]' },
  { open: '[', close: ']' },
  { open: '(', close: ')' },
  { open: '{', close: '}' },
  { open: '>', close: ']' },
]

const FLOWCHART_HEADER_PATTERN =
  /^[ \t]*(?:flowchart(?:-elk)?|graph)\b(?:[ \t]+(?:TB|TD|BT|RL|LR))?/
const IGNORED_LINE_PATTERN =
  /^\s*(?:%%|subgraph\b|direction\b|end\b|style\b|classDef\b|class\b|click\b|linkStyle\b)/

export function getFlowchartNodeLabel(source: string, nodeId: string): string | null {
  return findNodeLabelRange(source, nodeId)?.label ?? null
}

export function isFlowchartSource(source: string): boolean {
  return FLOWCHART_HEADER_PATTERN.test(diagramHeader(source)?.text ?? '')
}

export function getFlowchartNodeIdFromDomId(svgId: string, nodeDomId: string): string | null {
  const prefix = `${svgId}-flowchart-`
  if (!svgId || !nodeDomId.startsWith(prefix)) return null
  return nodeDomId.slice(prefix.length).match(/^(.+)-\d+$/)?.[1] ?? null
}

export function getFlowchartEdgeFromDomId<T>(
  edgeDomId: string,
  nodeIds: string[] | ReadonlyMap<string, T | null>,
  ast?: string,
): FlowchartEdge | null {
  const ids = Array.isArray(nodeIds) ? indexUnique(nodeIds) : nodeIds
  // A user-supplied edge ID need not encode either endpoint or a sequence number.
  if (ast?.startsWith('e:')) {
    const [, fromNodeId, toNodeId, rank] = /^e:([^>#]+)>([^>#]+)(?:#([1-9]\d*))?$/.exec(ast) ?? []
    if (fromNodeId === toNodeId || !ids.get(fromNodeId) || !ids.get(toNodeId)) return null
    return { fromNodeId, toNodeId, occurrence: Number(rank ?? 1) - 1 }
  }
  const body = edgeDomId.match(/(?:^|-)L[_-](.+)[_-]\d+$/)?.[1]
  if (!body) return null
  let match: FlowchartEdge | null = null
  // IDs themselves can contain either delimiter. Only accept a unique split.
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '_' && body[i] !== '-') continue
    const fromNodeId = body.slice(0, i)
    const toNodeId = body.slice(i + 1)
    if (fromNodeId === toNodeId || !ids.has(fromNodeId) || !ids.has(toNodeId)) continue
    if (match || !ids.get(fromNodeId) || !ids.get(toNodeId)) return null
    match = { fromNodeId, toNodeId }
  }
  return match
}

export { isEditableFlowchartNodeId }

export function updateFlowchartNodeLabel(
  source: string,
  nodeId: string,
  nextLabel: string,
): string | null {
  if (!nextLabel.trim()) return null
  const range = findNodeLabelRange(source, nodeId)
  if (!range) return null

  const encodedLabel = `"${encodeLabel(nextLabel)}"`
  const replacement =
    range.kind === 'bare'
      ? `[${encodedLabel}]`
      : range.kind === 'metadata-insert'
        ? ` label: ${encodedLabel},`
        : encodedLabel
  return source.slice(0, range.start) + replacement + source.slice(range.end)
}

export function insertFlowchartNode(
  source: string,
  shape: FlowchartNodeShape,
  label: string,
  afterNodeId: string | null = null,
): { source: string; nodeId: string } | null {
  if (!label.trim() || !isFlowchartSource(source)) return null
  const nodeId = getNextFlowchartNodeId(source)
  const declaration = createNodeDeclaration(nodeId, shape, label)
  const next = afterNodeId
    ? appendOutgoingEdges(source, [afterNodeId], declaration)
    : appendDeclaration(source, declaration)
  return next === null ? null : { source: next, nodeId }
}

function appendDeclaration(source: string, declaration: string) {
  const ending = source.match(/\r\n?|\n/)?.[0] ?? '\n'
  return source + (/[\r\n]$/.test(source) ? '' : ending) + '  ' + declaration
}

interface FlowNode extends Range { id: string; label: NodeLabelRange }
interface FlowLink extends Range { arrow: string; label: string; name?: string; referenced?: boolean }
interface Statement { text: string; offset: number; groups: FlowNode[][]; links: FlowLink[] }
interface FlowLine extends MermaidSourceLine { statements: Statement[] }
interface IndexedLink {
  line: FlowLine; statement: Statement; link: FlowLink
  left: FlowNode[]; right: FlowNode[]; grouped: boolean; index: number
}
type Flowchart = ReturnType<typeof flowchart>

// Parse complete chains. A quoted label can contain fake IDs,
// arrows, comments and semicolons. Keep unsupported statements untouched.
const identifier = /(?:[\p{L}\p{M}\p{N}_]|-(?![-.]))+/uy
const suffix = /:::(?:[\w,]|-(?![-.]))+/y
const edgeName = /([\p{L}\p{M}\p{N}_-]+)@/uy
const simpleLink = /([<ox]?(?:--+[-xo>]|==+[=xo>]|-?\.+-[xo>]?|~~~+))(?:[ \t]*\|("(?:\\.|[^"\\])*"|[^|\r\n]*)\|)?/y
const inlineLink = /([<ox]?(?:--|==|-\.))((?:[^"\r\n]|"(?:\\.|[^"\\])*")*?)(--+[-xo>]|==+[=xo>]|(?<!\.)\.+-[xo>]?)/y

function skipSpace(text: string, cursor: number) {
  while (text[cursor] === ' ' || text[cursor] === '\t') cursor++
  return cursor
}

function readFlowNode(text: string, start: number): FlowNode | null {
  identifier.lastIndex = start
  const id = identifier.exec(text)?.[0]
  if (!id) return null
  let end = start + id.length
  const shapeStart = skipSpace(text, end)
  let label: NodeLabelRange
  if (text.startsWith('@{', shapeStart)) {
    const data = findMetadataLabel(text, shapeStart)
    if (!data) return null
    label = { start: data.start, end: data.end, label: data.label ?? id,
      kind: data.label === null ? 'metadata-insert' : 'replace' }
    end = data.close + 1
  } else if ('[({>'.includes(text[shapeStart])) {
    const shape = findNodeShape(text, shapeStart)
    if (!shape) return null
    const content = shapeStart + shape.open.length
    const close = findShapeClose(text, content, shape)
    if (close < 0) return null
    label = { label: decodeLabel(text.slice(content, close)), start: content, end: close, kind: 'replace' }
    end = close + shape.close.length
  } else label = { label: id, start: end, end, kind: 'bare' }
  suffix.lastIndex = end
  if (suffix.test(text)) end = suffix.lastIndex
  return { id, start, end, label }
}

function readFlowLink(text: string, start: number): FlowLink | null {
  edgeName.lastIndex = start
  const name = '<-=.~'.includes(text[start]) ? undefined : edgeName.exec(text)?.[1]
  if (name) start = edgeName.lastIndex
  // Match complete arrows first: in A--oB-->C the "o" is a marker.
  simpleLink.lastIndex = start
  const plain = simpleLink.exec(text)
  if (plain) return { name, start, end: simpleLink.lastIndex, arrow: plain[1], label: decodeLabel(plain[2] ?? '') }
  inlineLink.lastIndex = start
  const inline = inlineLink.exec(text)
  if (!inline) return null
  const arrow = inline[1] + inline[3].slice(inline[3].startsWith('.') ? 1 : 2)
  return { name, start, end: inlineLink.lastIndex, arrow, label: decodeLabel(inline[2]) }
}

function parseStatement(text: string, offset: number): Statement {
  const untouched = (): Statement => ({ text, offset, groups: [], links: [] })
  if (!text || IGNORED_LINE_PATTERN.test(text) || FLOWCHART_HEADER_PATTERN.test(text)) return untouched()

  const groups: FlowNode[][] = []
  const links: FlowLink[] = []
  let group: FlowNode[] = []
  let cursor = 0
  while (cursor < text.length) {
    const node = readFlowNode(text, cursor)
    if (!node) return untouched()
    group.push(node)
    cursor = skipSpace(text, node.end)
    if (text[cursor] === '&') {
      cursor = skipSpace(text, cursor + 1)
      continue
    }
    groups.push(group)
    if (cursor === text.length) return { text, offset, groups, links }
    const link = readFlowLink(text, cursor)
    if (!link) return untouched()
    links.push(link)
    cursor = skipSpace(text, link.end)
    group = []
  }
  return untouched()
}

// Retain only the last edited chart. Index declarations once for the canvas,
// shape tools and insertion, without expanding A & B --> C & D into pairs.
const flowchart = memoizeSource((source: string) => {
  const nodes = new Map<string, {
    line: FlowLine; range: NodeLabelRange; open: string; repeated: boolean
    incoming: IndexedLink[]; outgoing?: FlowLine
  }>()
  const wires: IndexedLink[] = []
  const named = new Map<string, FlowLink>()
  const rules: { start: number; end: number; ids: number[] }[] = []
  let partial = false, untracked = false, invalidStyle = false, count = 0
  const header = diagramHeader(source)
  const raw = header && FLOWCHART_HEADER_PATTERN.test(header.text) ? scanMermaidSourceLines(source, header) : []
  const lines = raw.map(row => {
    const line: FlowLine = { ...row, statements: [] }
    let start = row.start
    for (const segment of row.segments) {
      const text = segment.trim()
      const offset = start + segment.indexOf(text)
      start += segment.length + 1
      if (!text) continue
      const statement = parseStatement(text, offset)
      line.statements.push(statement)
      const { groups, links } = statement
      if (!groups.length) {
        const rule = indexedStyle.exec(text)
        if (rule) {
          const start = offset + rule[1].length
          const ids = rule[2].split(',').map(Number)
          invalidStyle ||= ids.some(i => i >= count)
          rules.push({ start, end: start + rule[2].length, ids })
        }
        if (!IGNORED_LINE_PATTERN.test(text) && !FLOWCHART_HEADER_PATTERN.test(text)) {
          partial = true
          untracked ||= /--|==|-\.|~~~/.test(text)
        }
        const targets = named.size && /^(?:style|class|click)\s+(\S+)/.exec(text)?.[1]
        if (targets) for (const id of targets.split(',')) {
          const link = named.get(id)
          if (link) link.referenced = true
        }
        continue
      }
      for (let i = 0; i < groups.length; i++) {
        const right = groups[i]
        let wire: IndexedLink | undefined
        if (i) {
          const link = links[i - 1], left = groups[i - 1]
          if (link.name && !named.has(link.name)) named.set(link.name, link)
          wire = { line, statement, link, left, right, index: count, grouped: left.length !== 1 || right.length !== 1 }
          count += left.length * right.length
          wires.push(wire)
        }
        for (const { id, label, start } of right) {
          // An e1@{animate: true} declaration refers to the preceding named
          // edge. Removing just the wire would create a phantom node.
          const edge = named.size && named.get(id)
          if (edge) { edge.referenced = true; continue }
          let node = nodes.get(id)
          if (!node || label.kind !== 'bare') {
            const open = text.slice(skipSpace(text, start + id.length), label.start)
            const range = { ...label, start: offset + label.start, end: offset + label.end }
            node = { line, range, open, repeated: !!node && node.range.kind !== 'bare',
              incoming: node?.incoming ?? [], outgoing: node?.outgoing }
            nodes.set(id, node)
          }
          if (wire) node.incoming.push(wire)
          if (i < links.length) node.outgoing = line
        }
      }
    }
    return line
  })
  return { lines, nodes, wires, partial, rules, untracked, invalidStyle }
})

export function flowchartStructure(source: string) {
  const { wires, nodes, partial } = flowchart(source)
  const decisions = new Set<string>()
  const labels = new Map<string, string>()
  const edges: { from: string; to: string; label: string; arrow: string; grouped?: boolean }[] = []
  for (const [id, { range, open }] of nodes) {
    labels.set(id, range.label)
    if (open === '{') decisions.add(id)
  }
  let incomplete = partial
  for (const { left, right, link: { label, arrow }, grouped } of wires) {
    if (edges.length + left.length * right.length > 5000) { incomplete = true; continue }
    for (const a of left) for (const b of right) edges.push({ from: a.id, to: b.id, label, arrow, grouped })
  }
  return { labels, edges, partial: incomplete, decisions }
}

// Structural comparisons need every shape, including shapes that cannot
// currently be changed from the four-option toolbar.
export function flowchartForms(source: string) {
  const forms = new Map<string, string>()
  for (const [id, node] of flowchart(source).nodes) {
    forms.set(id, node.open || '[')
  }
  return forms
}

export function flowchartLabelRanges(source: string, ids: Pick<ReadonlySet<string>, 'has'>) {
  const ranges = new Map<string, NodeLabelRange>()
  // Callers may mutate their copy. Never expose the cached parser objects.
  for (const [id, { range }] of flowchart(source).nodes) if (ids.has(id)) ranges.set(id, { ...range })
  return ranges
}

const findNodeLabelRange = (source: string, id: string) => flowchart(source).nodes.get(id)?.range
export const hasFlowchartChildren = (source: string, id: string) => !!flowchart(source).nodes.get(id)?.outgoing

// Apply presets only to brand-new branches. Editing existing text must never repaint a user's line.
export function labelNewBranch(source: string, edge: FlowchartEdge, condition: string) {
  const named = updateFlowchartEdgeLabel(source, edge, condition)
  if (!named) return null
  const preset = condition === '是' ? '通过' : condition === '否' ? '驳回' : condition
  const style = routeStyles.find(route => !route.dashed && route.name === preset)
  if (!style) return named
  return updateEdgePaint(named, edge, { color: style.color, width: 2 }) ?? named
}

// Produce one atomic edit, keeping any user-defined styling authoritative.
export function insertDecisionPair(source: string, id: string) {
  if (flowchartShapeRange(source, id)?.shape !== 'diamond' || hasFlowchartChildren(source, id)) return null
  const children: string[] = []
  for (const [condition, label] of [['是', '通过'], ['否', '驳回']]) {
    const node = insertFlowchartNode(source, 'rectangle', label, id)
    if (!node) return null
    const named = labelNewBranch(node.source, { fromNodeId: id, toNodeId: node.nodeId }, condition)
    if (!named) return null
    source = named
    children.push(node.nodeId)
  }
  return { source, children }
}

export function getFlowchartParentNodeIds(source: string, nodeId: string): string[] {
  if (!isEditableFlowchartNodeId(nodeId)) return []
  const parents = new Set<string>()
  for (const { left } of flowchart(source).nodes.get(nodeId)?.incoming ?? []) {
    for (const { id } of left) if (id !== nodeId) parents.add(id)
  }
  return [...parents]
}

/** Insert after the last outgoing statement, retaining the subgraph indent. */
function appendOutgoingEdges(source: string, parents: string[], target: string) {
  const chart = flowchart(source)
  const { lines, nodes } = chart
  const additions = new Map<number, string[]>()
  for (const id of parents) {
    const node = nodes.get(id)
    const anchor = node?.outgoing ?? node?.line
    if (!anchor) return null
    const indent = anchor.content.match(/^\s*/)?.[0] ?? ''
    if (!additions.has(anchor.start)) additions.set(anchor.start, [])
    additions.get(anchor.start)!.push(indent + id + ' --> ' + target)
  }

  const ending = source.match(/\r\n?|\n/)?.[0] ?? '\n'
  let result = ''
  for (const line of lines) {
    result += line.content
    for (const addition of additions.get(line.start) ?? []) result += (line.ending || ending) + addition
    result += line.ending
  }
  return preserveLinkStyles(chart, result)
}

export function insertFlowchartSiblingNode(
  source: string, shape: FlowchartNodeShape, label: string, siblingNodeId: string,
): { source: string; nodeId: string } | null {
  if (!label.trim() || !isEditableFlowchartNodeId(siblingNodeId)) return null
  if (!flowchart(source).nodes.has(siblingNodeId)) return null
  const parents = getFlowchartParentNodeIds(source, siblingNodeId)
  const nodeId = getNextFlowchartNodeId(source)
  const next = parents.length ? appendOutgoingEdges(source, parents, nodeId) : source
  return next === null ? null : { source: appendDeclaration(next, createNodeDeclaration(nodeId, shape, label)), nodeId }
}

function rewriteLine(line: FlowLine, segments: string[]) {
  const content = segments.filter(Boolean).join('; ')
  const indent = line.content.match(/^\s*/)?.[0] ?? ''
  if (!content && !line.comment) return ''
  return indent + content + (content && line.comment ? ' ' : '') + line.comment + line.ending
}

const indexedStyle = /^(linkStyle[ \t]+)(\d+(?:[ \t]*,[ \t]*\d+)*)([ \t]+.*)$/

// linkStyle refers to a global zero-based position, even for grouped links.
// Match each surviving pair in source order, skipping only the removed parallel
// occurrence. Never change a number in a comment, label or default rule.
function preserveLinkStyles(before: Flowchart, next: string, removed?: FlowLink) {
  if (!before.rules.length) return next
  const after = flowchart(next)
  if (before.untracked || after.untracked) return null
  const positions = new Map<string, number[]>()
  const remap = new Map<number, number>()
  for (const [pass, { wires }] of [before, after].entries()) {
    let index = 0
    for (const { link, left, right } of wires) for (const from of left) for (const to of right) {
      const key = from.id + ' ' + to.id
      if (pass === 0) {
        if (link !== removed) {
          if (!positions.has(key)) positions.set(key, [])
          positions.get(key)!.push(index)
        }
      } else {
        const old = positions.get(key)?.shift()
        if (old !== undefined) remap.set(old, index)
      }
      index++
    }
  }
  let result = ''
  let available = 0
  for (const line of after.lines) {
    const parts: string[] = []
    let changed = false
    for (const { text, groups } of line.statements) {
      for (let i = 1; i < groups.length; i++) available += groups[i-1].length * groups[i].length
      const rule = indexedStyle.exec(text)
      if (!rule) { parts.push(text); continue }
      const indices = rule[2].split(',').flatMap(id => remap.get(Number(id)) ?? [])
      if (indices.some(i => i >= available)) return null
      if (indices.length) parts.push(rule[1] + indices.join(',') + rule[3])
      if (indices.join(',') !== rule[2]) changed = true
    }
    if (changed && !parts.length && paintRule.test(line.content.trim()) &&
        result.trimEnd().endsWith('\n' + paintMarker)) {
      result = result.trimEnd().slice(0, -paintMarker.length)
    }
    result += changed ? rewriteLine(line, parts) : line.content + line.ending
  }
  return result
}

export function deleteFlowchartNode(source: string, nodeId: string): string | null {
  return deleteFlowchartNodes(source, [nodeId])
}

/** Preserve runs of surviving nodes, never connect across a removed node. */
export function deleteFlowchartNodes(source: string, nodeIds: string[]): string | null {
  if (!nodeIds.length || !nodeIds.every(isEditableFlowchartNodeId)) return null
  const selected = new Set(nodeIds)
  const missing = new Set(selected)
  let result = ''
  const chart = flowchart(source)
  for (const line of chart.lines) {
    let changed = false
    const kept: string[] = []
    for (const { text, groups, links } of line.statements) {
      if (!groups.length) {
        const directive = text.match(/^((?:style|class|click)\s+)(\S+)(.*)$/)
        if (directive) {
          const targets = directive[2].split(',').filter(id => !selected.has(id)).join(',')
          if (targets !== directive[2]) changed = true
          if (targets) kept.push(directive[1] + targets + directive[3])
        } else {
          if (!IGNORED_LINE_PATTERN.test(text) && !FLOWCHART_HEADER_PATTERN.test(text) &&
              text.match(/(?:[\p{L}\p{M}\p{N}_]|-(?![-.]))+/gu)?.some(id => selected.has(id))) return null
          kept.push(text)
        }
        continue
      }
      if (!groups.some(group => group.some(node => selected.has(node.id)))) {
        kept.push(text)
        continue
      }
      changed = true
      let run = ''
      for (const [i, group] of groups.entries()) {
        const remaining: string[] = []
        for (const node of group) {
          if (selected.has(node.id)) missing.delete(node.id)
          else remaining.push(text.slice(node.start, node.end))
        }
        if (!remaining.length) {
          if (links[i - 1]?.referenced || links[i]?.referenced) return null
          if (run) kept.push(run)
          run = ''
          continue
        }
        if (run) run += text.slice(groups[i - 1].at(-1)!.end, group[0].start)
        run += remaining.join(' & ')
      }
      if (run) kept.push(run)
    }
    result += changed ? rewriteLine(line, kept) : line.content + line.ending
  }
  return missing.size ? null : preserveLinkStyles(chart, removeFlowchartNodeAnnotation(result, selected))
}

function matchingLinks(chart: Flowchart, { fromNodeId, toNodeId }: FlowchartEdge) {
  return chart.nodes.get(toNodeId)?.incoming.filter(wire => wire.left.some(node => node.id === fromNodeId)) ?? []
}

function findLink(chart: Flowchart, edge: FlowchartEdge, requireUnique = false) {
  const matches = matchingLinks(chart, edge)
  if (requireUnique && edge.occurrence === undefined && matches.length !== 1) return null
  const match = matches[edge.occurrence ?? 0]
  // Changing a grouped operator also changes the unselected edges.
  if (!match || match.grouped || (edge.parallelCount !== undefined && edge.parallelCount !== matches.length)) return null
  return match
}

const forwardArrow = /^(?:-{2,}|={2,}|-\.+-)>$/

// Count all links to the same destination, including unsupported operators,
// so the selected route identifies the same occurrence as a click on its wire.
export function insertionRoutes(source: string, fromNodeId: string) {
  const { edges, partial } = flowchartStructure(source)
  if (partial) return []
  const seen = new Map<string, number>()
  const routes = []
  for (const { from, to, arrow, grouped, label } of edges) {
    if (from !== fromNodeId || from === to) continue
    const occurrence = seen.get(to) ?? 0
    seen.set(to, occurrence + 1)
    if (!grouped && forwardArrow.test(arrow)) routes.push({ fromNodeId, toNodeId: to, occurrence, label })
  }
  return routes.map(route => ({ ...route, parallelCount: seen.get(route.toNodeId)! }))
}

function forwardLink(chart: Flowchart, edge: FlowchartEdge) {
  if (chart.invalidStyle || (chart.untracked && chart.rules.length)) return null
  const match = findLink(chart, edge)
  return match && forwardArrow.test(match.link.arrow) ? match : null
}

export function canInsertFlowchartStep(source: string, edge: FlowchartEdge) {
  return edge.fromNodeId !== edge.toNodeId && !!forwardLink(flowchart(source), edge)
}

export function locateFlowchartEdge(source: string, edge: FlowchartEdge) {
  const match = matchingLinks(flowchart(source), edge)[edge.occurrence ?? 0]
  return match ? source.slice(0, match.statement.offset + match.link.start).split(/\r\n?|\n/).length : 1
}

export function insertFlowchartStep(source: string, edge: FlowchartEdge, label: string, shape: FlowchartNodeShape = 'rectangle') {
  if (!label.trim() || label.length > 5000 || edge.fromNodeId === edge.toNodeId) return null
  const chart = flowchart(source)
  const match = forwardLink(chart, edge)
  if (!match) return null
  const nodeId = getNextFlowchartNodeId(source)
  const position = match.statement.offset + match.link.end
  // Insert into the chain, keeping the original condition byte-for-byte
  // on the first half, including inline labels and quoted delimiters.
  const second = ' ' + createNodeDeclaration(nodeId, shape, label.trim()) + ' ' + match.link.arrow
  // Splitting one edge shifts only later indices. Edit valid rules from
  // right to left so statement offsets (including inline rules) stay intact.
  for (let r = chart.rules.length - 1; r >= 0; r--) {
    const { ids, start, end } = chart.rules[r]
    if (start < position || ids.every(i => i < match.index)) continue
    const shifted = ids.flatMap(i => i < match.index ? i : i === match.index ? [i, i + 1] : i + 1)
    source = source.slice(0, start) + shifted.join(',') + source.slice(end)
  }
  const suffix = source.slice(position)
  return { source: source.slice(0, position) + second + (/^\s/.test(suffix) ? '' : ' ') + suffix, nodeId }
}

export function getFlowchartEdgeLabel(source: string, edge: FlowchartEdge): string | null {
  return findLink(flowchart(source), edge)?.link.label ?? null
}

export function updateFlowchartEdgeLabel(source: string, edge: FlowchartEdge, label: string): string | null {
  if (label.length > 5000) return null
  const match = findLink(flowchart(source), edge)
  if (!match) return null
  const { link, statement: { offset } } = match
  // Quoted pipe labels support literal pipes, including in the middle of text.
  const encoded = encodeLabel(label)
  const replacement = link.arrow + (label.trim() ? '|"' + encoded + '"|' : '')
  return source.slice(0, offset + link.start) + replacement + source.slice(offset + link.end)
}

export function deleteFlowchartEdge(
  source: string, fromNodeId: string, toNodeId: string, occurrence = 0,
): string | null {
  if (fromNodeId === toNodeId || !isEditableFlowchartNodeId(fromNodeId) || !isEditableFlowchartNodeId(toNodeId)) return null
  const chart = flowchart(source)
  const match = findLink(chart, { fromNodeId, toNodeId, occurrence })
  if (!match || match.link.referenced) return null
  const { line, statement, left: [from], right: [to] } = match
  const { text } = statement
  let replacement: string
  if (statement.links.length > 1) {
    replacement = text.slice(0, from.end) + '; ' + text.slice(to.start)
  } else {
    // Keep explicit declarations and any endpoint that would otherwise disappear.
    const elsewhere = new Set<string>()
    for (const row of chart.lines) {
      for (const other of row.statements) {
        if (other === statement) continue
        for (const group of other.groups) for (const node of group) elsewhere.add(node.id)
      }
    }
    replacement = [from, to].filter(node => node.end > node.start + node.id.length || !elsewhere.has(node.id))
      .map(node => text.slice(node.start, node.end)).join('; ')
  }
  const updated = rewriteLine(line, line.statements.map(item => item === statement ? replacement : item.text))
  const next = source.slice(0, line.start) + updated + source.slice(line.end + line.ending.length)
  return preserveLinkStyles(chart, /[\r\n]$/.test(source) ? next : next.replace(/(?:\r\n?|\n)$/, ''), match.link)
}

export const routeStyles = [
  { name: '通过', color: '#15803d', dashed: false },
  { name: '驳回', color: '#dc2626', dashed: false },
  { name: '返回', color: '#7c3aed', dashed: true },
] as const

export function insertFlowchartEdge(source: string, fromNodeId: string, toNodeId: string, asReturn = false): string | null {
  if (fromNodeId === toNodeId || !isEditableFlowchartNodeId(fromNodeId) || !isEditableFlowchartNodeId(toNodeId)) return null
  if (!flowchart(source).nodes.has(toNodeId) || getFlowchartParentNodeIds(source, toNodeId).includes(fromNodeId)) return null
  const next = appendOutgoingEdges(source, [fromNodeId], toNodeId)
  if (!asReturn || !next) return next
  const edge = { fromNodeId, toNodeId }
  const dashed = updateEdgeOperator(next, edge, '-.->')
  if (!dashed) return null
  return updateEdgePaint(dashed, edge, { color: routeStyles[2].color, width: 2 }) ?? dashed
}

export function reorderFlowchartNode(source: string, nodeId: string, targetNodeId: string): string | null {
  if (nodeId === targetNodeId || !isEditableFlowchartNodeId(nodeId) || !isEditableFlowchartNodeId(targetNodeId)) return null
  const chart = flowchart(source)
  const { lines, nodes } = chart
  function single(id: string) {
    const links = nodes.get(id)?.incoming
    if (links?.length !== 1) return
    const { line, statement, grouped, left } = links[0]
    if (!grouped && line.statements.length === 1 && statement.links.length === 1) {
      return { index: lines.indexOf(line), parent: left[0].id }
    }
  }
  const item = single(nodeId), target = single(targetNodeId)
  if (!item || !target || item.parent !== target.parent) return null
  const indent = (i: number) => lines[i].content.match(/^\s*/)?.[0]
  if (indent(item.index) !== indent(target.index)) return null
  const content = lines.map(line => line.content)
  const [moved] = content.splice(item.index, 1)
  content.splice(target.index - Number(item.index < target.index), 0, moved)
  return preserveLinkStyles(chart, content.map((text, i) => text + lines[i].ending).join(''))
}

export function replaceMermaidBlockCode(
  documentSource: string,
  block: MermaidBlock,
  nextCode: string,
): string | null {
  if (
    block.startOffset < 0 ||
    block.endOffset < block.startOffset ||
    block.endOffset > documentSource.length
  ) {
    return null
  }

  const originalCode = documentSource.slice(block.startOffset, block.endOffset)
  if (originalCode.replace(/\r\n?/g, '\n') !== block.code) return null

  const original = /[\r\n]/.test(originalCode) ? originalCode : documentSource.slice(block.endOffset, block.endOffset + 2)
  const formattedCode = preserveLineEndings(original, nextCode.replace(/\r\n?/g, '\n'))
  return (
    documentSource.slice(0, block.startOffset) +
    formattedCode +
    documentSource.slice(block.endOffset)
  )
}

function findMetadataLabel(
  line: string,
  start: number,
): { label: string | null; start: number; end: number; close: number } | null {
  if (!line.startsWith('@{', start)) return null
  const close = findShapeClose(line, start + 2, { open: '{', close: '}' })
  if (close < 0) return null

  const contentStart = start + 2
  const content = line.slice(contentStart, close)
  const labelPattern = /\blabel\s*:/g
  let match: RegExpExecArray | null

  while ((match = labelPattern.exec(content))) {
    if (isInsideQuotedText(content, match.index)) continue
    const rawValueStart = match.index + match[0].length
    const valueStart = rawValueStart + (content.slice(rawValueStart).match(/^\s*/)?.[0].length ?? 0)
    if (content[valueStart] === '"') {
      const valueEnd = findClosingQuote(content, valueStart + 1)
      if (valueEnd < 0) return null
      return {
        close, label: decodeLabel(content.slice(valueStart, valueEnd + 1)),
        start: contentStart + valueStart,
        end: contentStart + valueEnd + 1,
      }
    }

    const comma = findUnquotedToken(content.slice(valueStart), ',')
    const valueEnd = valueStart + comma
    return {
      close, label: decodeLabel(content.slice(valueStart, valueEnd)),
      start: contentStart + valueStart,
      end: contentStart + valueEnd,
    }
  }

  return { label: null, start: contentStart, end: contentStart, close }
}

function findClosingQuote(source: string, start: number): number {
  for (let index = start; index < source.length; index += 1) {
    if (source[index] === '"' && !isEscaped(source, index)) return index
  }
  return -1
}

function findNodeShape(line: string, start: number): NodeShape | null {
  return NODE_SHAPES.find((shape) => line.startsWith(shape.open, start)) ?? null
}

function findShapeClose(line: string, start: number, shape: NodeShape): number {
  const { open, close, alternate } = shape
  const nested = open.length === 1 && open !== '>'
  let depth = 1
  let quoted = false
  for (let index = start; index <= line.length - close.length; index++) {
    if (quoted && line[index] === '\\') { index++; continue }
    if (line[index] === '"') quoted = !quoted
    if (quoted) continue
    if (nested && line[index] === open) depth++
    if (line.startsWith(close, index) || (alternate && line.startsWith(alternate, index))) {
      if (--depth === 0) return index
    }
  }
  return -1
}

function findUnquotedToken(source: string, token: string): number {
  let quoted = false
  for (let index = 0; index <= source.length - token.length; index += 1) {
    if (source[index] === '"' && !isEscaped(source, index)) quoted = !quoted
    if (!quoted && source.startsWith(token, index)) return index
  }
  return source.length
}

function isInsideQuotedText(source: string, end: number): boolean {
  let quoted = false
  for (let index = 0; index < end; index += 1) {
    if (source[index] === '"' && !isEscaped(source, index)) quoted = !quoted
  }
  return quoted
}

export function getNextFlowchartNodeId(source: string): string {
  // The old substring check also reserved 1 when newNode10 appeared.
  const occupied = new Set<number>()
  for (const [, digits] of source.matchAll(/newNode([1-9][0-9]*)/g)) {
    let prefix = 0
    for (const digit of digits) {
      prefix = prefix * 10 + Number(digit)
      if (prefix > source.length) break
      occupied.add(prefix)
    }
  }
  let index = 1
  while (occupied.has(index)) index++
  return `newNode${index}`
}

const delimiters = {
  rectangle: ['[', ']'], rounded: ['(', ')'], diamond: ['{', '}'], circle: ['((', '))'],
} as const

function createNodeDeclaration(nodeId: string, shape: FlowchartNodeShape, label: string): string {
  const [open, close] = delimiters[shape]
  return nodeId + open + '"' + encodeLabel(label) + '"' + close
}

const shapeByOpen = new Map((Object.keys(delimiters) as FlowchartNodeShape[]).map(key => [String(delimiters[key][0]), key]))

export function flowchartShapeRange(source: string, nodeId: string) {
  const { nodes, partial } = flowchart(source)
  const node = nodes.get(nodeId)
  if (partial || !node || node.repeated || node.range.kind === 'bare') return
  const { open, range } = node
  const shape = shapeByOpen.get(open)
  if (!shape) return
  const raw = source.slice(range.start, range.end)
  if (!raw.trim() || (!raw.startsWith('"') && /[()[\]{}]/.test(raw))) return
  return { shape, start: range.start - open.length, end: range.end + delimiters[shape][1].length, raw }
}

export function updateFlowchartNodeShape(source: string, id: string, shape: FlowchartNodeShape) {
  const range = flowchartShapeRange(source, id)
  if (!range) return null
  if (range.shape === shape) return source
  const [open, close] = delimiters[shape]
  return source.slice(0, range.start) + open + range.raw + close + source.slice(range.end)
}

export interface EdgePaint { color: string; width: number }
const paintMarker = '%% mermaid-studio:edge-paint'
const paintRule = /^linkStyle (\d+(?:,\d+)*) stroke:(#[a-fA-F0-9]{6}),stroke-width:([1-6])px$/

export function edgePaintState(source: string, edge: FlowchartEdge) {
  const chart = flowchart(source)
  const { lines, wires, partial } = chart
  if (partial || wires.some(wire => wire.grouped || wire.link.name) ||
      (edge.renderedCount !== undefined && wires.length !== edge.renderedCount)) return null
  const match = findLink(chart, edge, true)
  if (!match) return null
  const { index } = match
  let managed
  for (const [i, line] of lines.entries()) {
    if (line.protected) continue
    const rule = line.content.trim().match(paintRule)
    if (rule && lines[i-1]?.content.trim() === paintMarker) {
      if (!rule[1].split(',').includes(String(index))) continue
      if (managed) return null
      managed = { start: lines[i-1].start, end: line.start + line.content.length,
        remaining: rule[1].split(',').filter(id => id !== String(index)),
        paint: { color: rule[2], width: Number(rule[3]) } }
    } else if (managed && line.statements.some(s => /^linkStyle\b/.test(s.text))) return null
  }
  return { index, managed }
}

export function updateEdgePaint(source: string, edge: FlowchartEdge, paint: EdgePaint | null) {
  const state = edgePaintState(source, edge)
  if (!state || (paint && (!/^#[a-fA-F0-9]{6}$/.test(paint.color) || !Number.isInteger(paint.width) || paint.width < 1 || paint.width > 6))) return null
  const { index, managed } = state
  const nl = source.match(/\r\n?|\n/)?.[0] ?? '\n'
  const format = (ids: string, value: EdgePaint) =>
    nl + paintMarker + nl + 'linkStyle ' + ids + ' stroke:' + value.color + ',stroke-width:' + value.width + 'px'
  if (managed) {
    const keep = managed.remaining.length ? format(managed.remaining.join(','), managed.paint) : ''
    const before = source.slice(0, managed.start).replace(/(?:\r\n?|\n)$/, '')
    source = before + keep + source.slice(managed.end)
  }
  return paint ? source + format(String(index), paint) : source
}

export const edgeOperators = [
  ['---', '-->', '<-->'],
  ['-.-', '-.->', '<-.->'],
  ['===', '==>', '<==>'],
]

export function edgeOperator(source: string, edge: FlowchartEdge) {
  const match = findLink(flowchart(source), edge, true)
  if (!match || match.statement.links.length !== 1) return null
  const { link, statement: { offset } } = match
  const start = offset + link.start
  // Inline labels split the operator in two. Leave those and long links intact.
  if (!edgeOperators.some(row => row.includes(link.arrow)) || !source.startsWith(link.arrow, start)) return null
  return { start, arrow: link.arrow }
}

export function updateEdgeOperator(source: string, edge: FlowchartEdge, arrow: string) {
  const current = edgeOperator(source, edge)
  if (!current || !edgeOperators.some(row => row.includes(arrow))) return null
  return source.slice(0, current.start) + arrow + source.slice(current.start + current.arrow.length)
}
