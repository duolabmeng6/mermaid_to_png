import { expandedSource, restoreAnnotations, withoutPrivateMarkers } from './aiPrivacy'
import { isFlowchartSource } from './editFlowchartNode'
import { compareFlows, type DiagramGraph } from './flowChanges'
import { getMindmapNodeStructure, isMindmapSource } from './editMindmapNode'
import { restoreNodeAppearances } from './nodeAppearance'
import { scanMermaidSourceLines } from './mermaidSourceLines'

function directives(source: string) {
  if (!/\b(?:style|class|classDef|linkStyle|click)\s/.test(source)) return []
  return scanMermaidSourceLines(source).flatMap(line => line.segments.map(s => s.trim())
    .filter(s => /^(?:style|class|classDef|linkStyle|click)\s/.test(s)))
}

// Attach only local data with an unambiguous match. An unrelated, from-scratch
// proposal must not inherit private notes just because it reuses ID "A".
export function prepareProposal(original: string, generated: string, fromScratch: boolean) {
  const local = expandedSource(original)
  const notes = restoreAnnotations(local, fromScratch ? '' : generated)
  const next = fromScratch ? withoutPrivateMarkers(generated) : notes.source
  const appearance = restoreNodeAppearances(local, next, fromScratch)
  const custom = difference(directives(appearance.oldBase), directives(appearance.newBase))
  return {
    source: appearance.source, kept: notes.kept, total: notes.total,
    styles: appearance.kept, styleCount: appearance.total, custom,
    loss: notes.kept < notes.total || appearance.kept < appearance.total || custom.length > 0,
  }
}

function difference(left: string[], right: string[]) {
  const counts = new Map<string, number>()
  for (const value of right) counts.set(value, (counts.get(value) ?? 0) + 1)
  return left.filter(value => {
    const count = counts.get(value)
    if (!count) return true
    counts.set(value, count - 1)
    return false
  })
}
function mindmap(source: string): DiagramGraph {
  const labels = new Map<string, string>()
  const edges: DiagramGraph['edges'] = []
  const ids: string[] = []
  const occurrences = new Map<string, number>()
  let partial = false
  for (const node of getMindmapNodeStructure(source)) {
    const ordinal = (occurrences.get(node.label) ?? 0) + 1
    occurrences.set(node.label, ordinal)
    if (ordinal > 1) partial = true
    const id = JSON.stringify([node.label, ordinal])
    labels.set(id, node.label)
    ids.push(id)
    if (node.parentIndex !== null) edges.push({ from: ids[node.parentIndex], to: id, label: '', arrow: '-->' })
  }
  return { labels, edges, partial }
}

export function compareDiagrams(original: string, proposed: string) {
  const before = withoutPrivateMarkers(expandedSource(original))
  const after = withoutPrivateMarkers(proposed)
  const analysis = isFlowchartSource(before) && isFlowchartSource(after) ? compareFlows(before, after)
    : isMindmapSource(before) && isMindmapSource(after) ? compareFlows(mindmap(before), mindmap(after)) : undefined
  const groups: { title: string; items: string[]; kind: 'added' | 'removed' | 'changed' }[] = []
  function group(title: string, items: string[], kind: typeof groups[number]['kind']) {
    if (items.length) groups.push({ title, items, kind })
  }
  if (analysis) {
    // Count each matched edge once, using precisely the same marks as the canvas.
    const { before: a, after: b, changes } = analysis
    const kinds = ['added', 'removed', 'changed'] as const
    const names = { added: '新增', removed: '移除', changed: '修改' }
    for (const kind of kinds) {
      const nodes = changes.filter(c => !c.to && c.kind === kind)
      const renamed = (id: string) => a.graph.labels.get(id) !== b.graph.labels.get(id)
      if (kind === 'changed') {
        group('改名', nodes.filter(n => renamed(n.id)).map(n => n.text), kind)
        group('修改外观', nodes.filter(n => !renamed(n.id)).map(n => n.text), kind)
      } else group(names[kind] + '节点', nodes.map(n => n.text), kind)
    }
    for (const kind of kinds)
      group(names[kind] + '连线', changes.filter(c => c.to && c.kind === kind).map(c => c.text), kind)
  } else {
    const lines = (s: string) => s.split(/\r\n?|\n/).filter(line => line.trim())
    group('新增源码', difference(lines(after), lines(before)), 'added')
    group('移除源码', difference(lines(before), lines(after)), 'removed')
  }
  return { before, after, groups, analysis, partial: !analysis || analysis.before.graph.partial || analysis.after.graph.partial }
}
