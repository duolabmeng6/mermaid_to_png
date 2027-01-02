import { extractMermaidBlocks, type MermaidBlock } from './extractMermaidBlocks'
import { flowchartStructure, getFlowchartNodeLabel, isFlowchartSource } from './editFlowchartNode'
import { getMindmapNodeIndexFromDomId, getMindmapNodeStructure, isMindmapSource, type MindmapNodeSummary } from './editMindmapNode'
import type { WorkDocument } from './workDocuments'

export interface DiagramRef { index: number; count: number; title: string; signature: string }
export interface DocumentLink {
  id: string
  diagram: DiagramRef
  key: string
  label: string
  target: string
  page: DiagramRef
}

export function validRef(value: DiagramRef) {
  return !!value && Number.isSafeInteger(value.index) && value.index >= 0 && Number.isSafeInteger(value.count) &&
    value.index < value.count && typeof value.title === 'string' && typeof value.signature === 'string'
}
export function validLink(link: DocumentLink) {
  return !!link && validRef(link.diagram) && validRef(link.page) &&
    [link.id, link.key, link.target, link.label].every(value => typeof value === 'string' && !!value.trim())
}

// A lightweight change detector for unnamed Markdown blocks. Never use the
// title of a document for identity: different documents can share a title.
function signature(code: string) {
  let value = 0
  for (let i = 0; i < code.length; i++) value = (Math.imul(value, 31) + code.charCodeAt(i)) | 0
  return code.length + '.' + (value >>> 0)
}
export function diagramRef(blocks: MermaidBlock[], index: number): DiagramRef {
  const { title, code } = blocks[index]
  return { index, title: title || '', count: blocks.length, signature: signature(code) }
}

export function resolveDiagram(blocks: MermaidBlock[], ref: DiagramRef): number {
  if (ref.count === 1 && blocks.length === 1) return 0
  const indexes = blocks.map((_,i) => i)
  if (ref.title) {
    const named = indexes.filter(i => blocks[i].title === ref.title)
    if (named.length === 1) return named[0]
  }
  const same = indexes.filter(i => signature(blocks[i].code) === ref.signature)
  if (same.length === 1) return same[0]
  // Two identical anonymous blocks have no independent identity after a move.
  return same.length === ref.count && blocks.length === ref.count ? ref.index : -1
}

// A page can carry many links and an SOP draft. Reuse lookups for this
// operation only. Distinct anonymous or stale references must stay distinct.
function byDiagram<T>(read: (ref: DiagramRef) => T) {
  const cache = new Map<string, T>()
  return (ref: DiagramRef) => {
    const key = JSON.stringify([ref.index, ref.count, ref.title, ref.signature])
    if (!cache.has(key)) cache.set(key, read(ref))
    return cache.get(key)
  }
}

function mindKey(nodes: MindmapNodeSummary[], index: number) {
  const labels: string[] = []
  for (let node = nodes[index]; node; node = nodes[node.parentIndex ?? -1]) labels.push(node.label)
  return 'm:' + JSON.stringify(labels)
}
function mindIndex(nodes: MindmapNodeSummary[], key: string, label: string) {
  const matches = nodes.filter(node => node.label === label && mindKey(nodes,node.index) === key)
  return matches.length === 1 ? matches[0].index : -1
}

export function linkAnchor(code: string, id: string) {
  if (isMindmapSource(code)) {
    const index = getMindmapNodeIndexFromDomId(id)
    const nodes = getMindmapNodeStructure(code)
    if (index === null || !nodes[index]) return
    const { label } = nodes[index], key = mindKey(nodes,index)
    if (mindIndex(nodes,key,label) === index) return { key, label }
  } else if (isFlowchartSource(code)) {
    const name = getFlowchartNodeLabel(code,id)
    if (name !== null) return { key: 'f:' + id, label: name || id }
  }
}

export function chartLinks(doc: WorkDocument | undefined, index: number, view: string) {
  const map = new Map<string, DocumentLink>()
  if (!doc?.links?.length) return map
  const blocks = extractMermaidBlocks(doc.code)
  const tree = isMindmapSource(view) ? getMindmapNodeStructure(view) : undefined
  const names = isFlowchartSource(view) ? flowchartStructure(view).labels : undefined
  const locate = byDiagram(ref => resolveDiagram(blocks, ref))
  for (const link of doc.links) {
    if (locate(link.diagram) !== index) continue
    if (link.key.startsWith('f:') && names?.has(link.key.slice(2))) map.set(link.key.slice(2), link)
    else if (tree) {
      const i = mindIndex(tree,link.key,link.label)
      if (i >= 0) map.set('node_' + i,link)
    }
  }
  return map
}

export function linkTarget(doc: WorkDocument | undefined, link: Pick<DocumentLink,'target'|'page'>) {
  if (doc?.id !== link.target) return
  const blocks = extractMermaidBlocks(doc.code)
  const index = resolveDiagram(blocks,link.page)
  if (index < 0) return
  const block = blocks[index]
  const title = doc.title + (blocks.length > 1 ? ' · ' + (block.title || '第 ' + (index+1) + ' 张图') : '')
  return { title, index, block }
}

// A mind map uses positional DOM IDs. Track an unambiguous rename or branch
// move while editing instead of silently switching to the next node by index.
export function followLinkEdits(doc: WorkDocument, code: string) {
  if ((!doc.links?.length && !doc.sopDrafts?.length) || code === doc.code) return
  const before = extractMermaidBlocks(doc.code), after = extractMermaidBlocks(code)
  const locate = byDiagram(diagram => {
    const old = resolveDiagram(before, diagram)
    if (old < 0) return
    let index = resolveDiagram(after, diagram)
    if (index < 0 && before.length === after.length && before.every((b,i) => i === old || b.code === after[i].code)) index = old
    if (index < 0) return
    const from = before[old].code, to = after[index].code
    const page = diagramRef(after, index)
    if (!doc.links?.length) return { page }
    if (isFlowchartSource(to)) return { page, labels: flowchartStructure(to).labels }
    if (!isMindmapSource(from) || !isMindmapSource(to)) return { page }
    const a = getMindmapNodeStructure(from), b = getMindmapNodeStructure(to)
    const renamed = a.length === b.length && a.every((n,i) => n.parentIndex === b[i].parentIndex) &&
      a.filter((n,i) => n.label !== b[i].label).length === 1
    return { page, a, b, renamed }
  })
  if (doc.sopDrafts) doc.sopDrafts = doc.sopDrafts.map(draft => {
    const found = locate(draft.diagram)
    return found ? { ...draft, diagram: { ...found.page } } : draft
  })
  doc.links = doc.links?.map(link => {
    const found = locate(link.diagram)
    if (!found) return link
    const { page, labels, a, b, renamed } = found
    const next = { ...link, diagram: { ...page } }
    if (link.key.startsWith('f:') && labels) {
      next.label = labels.get(link.key.slice(2)) || link.label
    } else if (a && b) {
      if (mindIndex(b,link.key,link.label) >= 0) return next
      const previous = mindIndex(a,link.key,link.label)
      if (previous < 0) return next
      let id = previous
      if (!renamed) {
        const same = b.filter(n => n.label === link.label)
        if (same.length !== 1 || a.filter(n => n.label === link.label).length !== 1) return next
        id = same[0].index
      }
      next.key = mindKey(b,id)
      next.label = b[id].label
    }
    return next
  })
}
