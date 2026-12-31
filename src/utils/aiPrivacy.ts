import { indexUnique } from './mermaidSourceLines'
import { expandAllMindmapBranches, getMindmapNodeStructure, isMindmapSource,
  mindmapAnnotations, updateMindmapNodeAnnotations } from './editMindmapNode'
import { flowchartLabelRanges, isFlowchartSource } from './editFlowchartNode'
import { flowAnnotations, flowEntries, updateFlowchartNodeAnnotations, type NodeAnnotation } from './nodeAnnotation'

// Even a damaged, unknown-version or nested marker must not leak through a request.
// A fold is a base64-encoded sub-tree which may itself contain annotations.
const marker = /%%[ \t]*mermaid-image-studio:(?:node-note|flow-note|fold):/i
export function withoutPrivateMarkers(text: string) {
  if (!marker.test(text)) return text
  return text.replace(/^[ \t]*%%[ \t]*mermaid-image-studio:(?:node-note|flow-note|fold):[^\r\n]*(?:\r\n?|\n|$)/gim, '')
    .replace(/%%[ \t]*mermaid-image-studio:(?:node-note|flow-note|fold):[^\r\n]*/gi, '').trimEnd()
}
export function expandedSource(source: string) {
  if (!source.includes('mermaid-image-studio:fold:')) return source
  const full = expandAllMindmapBranches(source)
  if (full === null || full.includes('mermaid-image-studio:fold:')) {
    throw new Error('无法安全读取折叠分支，请先展开脑图或选择「从头绘制」。')
  }
  return full
}

export function referenceData(source: string) {
  const full = expandedSource(source)
  const notes: { node: string; note: string; url: string }[] = []
  if (marker.test(full)) {
    if (isMindmapSource(full)) {
      for (const item of mindmapAnnotations(full)) notes.push({ node: item.label, ...item.annotation })
    } else if (isFlowchartSource(full)) {
      for (const { nodeId, annotation } of flowEntries(full)) notes.push({ node: nodeId, ...annotation })
    }
  }
  return { source: withoutPrivateMarkers(full), notes, expanded: full !== source }
}

const uniqueLabels = (source: string) => indexUnique(getMindmapNodeStructure(source), node => node.label)

/** Never trust annotations supplied by a model. Keep only unambiguous local matches. */
export function restoreAnnotations(original: string, generated: string) {
  const source = withoutPrivateMarkers(generated)
  const clean = { source, kept: 0, total: 0 }
  if (!marker.test(original)) return clean
  const local = expandedSource(original)
  if (isMindmapSource(local)) {
    const notes = mindmapAnnotations(local)
    if (!notes.length) return clean
    const from = uniqueLabels(local)
    const to = uniqueLabels(source)
    const updates = new Map<number, NodeAnnotation>()
    for (const { label, annotation } of notes) {
      const target = to.get(label)
      if (target && from.get(label)) updates.set(target.index, annotation)
    }
    const result = updates.size ? updateMindmapNodeAnnotations(source, updates) : null
    return { source: result ?? source, kept: result ? updates.size : 0, total: notes.length }
  }
  if (!isFlowchartSource(local)) return clean
  const notes = flowAnnotations(local)
  const total = notes.size
  if (!total) return clean
  const matches = flowchartLabelRanges(source, notes)
  for (const id of notes.keys()) if (!matches.has(id)) notes.delete(id)
  return { source: updateFlowchartNodeAnnotations(source, notes), kept: notes.size, total }
}
