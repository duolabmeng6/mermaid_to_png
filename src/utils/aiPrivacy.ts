import { expandAllMindmapBranches, getMindmapNodeStructure, isMindmapSource,
  mindmapAnnotations, updateMindmapNodeAnnotation } from './editMindmapNode'
import { flowchartLabelRanges, isFlowchartSource } from './editFlowchartNode'
import { flowEntries, updateFlowchartNodeAnnotation, type NodeAnnotation } from './nodeAnnotation'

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

function uniqueLabels(items: ReturnType<typeof getMindmapNodeStructure>) {
  const indices = new Map<string, number>()
  for (const { label, index } of items) indices.set(label, indices.has(label) ? -1 : index)
  return indices
}

/** Never trust annotations supplied by a model. Keep only unambiguous local matches. */
export function restoreAnnotations(original: string, generated: string) {
  let result = withoutPrivateMarkers(generated)
  let kept = 0
  let total = 0
  if (!marker.test(original)) return { source: result, kept, total }
  const local = expandedSource(original)
  if (isMindmapSource(local)) {
    const from = uniqueLabels(getMindmapNodeStructure(local))
    const to = uniqueLabels(getMindmapNodeStructure(result))
    for (const { label, annotation } of mindmapAnnotations(local)) {
      total++
      const index = to.get(label)
      if (index === undefined || index < 0 || from.get(label) === -1) continue
      const next = updateMindmapNodeAnnotation(result, index, annotation)
      if (next) { result = next; kept++ }
    }
  } else if (isFlowchartSource(local)) {
    const notes = new Map<string, NodeAnnotation>()
    for (const { nodeId, annotation } of flowEntries(local)) notes.set(nodeId, annotation)
    total = notes.size
    if (total) {
      const matches = flowchartLabelRanges(result, new Set(notes.keys()))
      for (const [id, annotation] of notes) {
        if (!matches.has(id)) continue
        result = updateFlowchartNodeAnnotation(result, id, annotation)
        kept++
      }
    }
  }
  return { source: result, kept, total }
}
