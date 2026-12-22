import { expandedSource, restoreAnnotations, withoutPrivateMarkers } from './aiPrivacy'
import { flowchartStructure, isFlowchartSource } from './editFlowchartNode'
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
type Graph = Omit<ReturnType<typeof flowchartStructure>, 'decisions'>
function structure(source: string): Graph | undefined {
  if (isFlowchartSource(source)) return flowchartStructure(source)
  if (!isMindmapSource(source)) return
  const labels = new Map<string, string>()
  const edges: Graph['edges'] = []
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

function routes(graph: Graph) {
  return graph.edges.map(e => JSON.stringify([e.from, e.to, e.arrow, e.label]))
}
function describe(route: string, graph: Graph) {
  const [from, to, arrow, label] = JSON.parse(route)
  return [graph.labels.get(from), arrow === '-->' ? '→' : arrow, graph.labels.get(to), label && '（' + label + '）'].filter(Boolean).join(' ')
}

export function compareDiagrams(original: string, proposed: string) {
  const before = withoutPrivateMarkers(expandedSource(original))
  const after = withoutPrivateMarkers(proposed)
  const a = structure(before)
  const b = structure(after)
  const groups: { title: string; items: string[]; kind: 'added' | 'removed' | 'changed' }[] = []
  function group(title: string, items: string[], kind: typeof groups[number]['kind']) {
    if (items.length) groups.push({ title, items, kind })
  }
  const comparable = a && b && isFlowchartSource(before) === isFlowchartSource(after)
  if (comparable) {
    group('新增节点', [...b.labels].filter(([id]) => !a.labels.has(id)).map(([, v]) => v), 'added')
    group('移除节点', [...a.labels].filter(([id]) => !b.labels.has(id)).map(([, v]) => v), 'removed')
    group('改名', [...a.labels].flatMap(([id, label]) => b.labels.has(id) && b.labels.get(id) !== label
      ? [label + ' → ' + b.labels.get(id)] : []), 'changed')
    const oldRoutes = routes(a), newRoutes = routes(b)
    group('新增连线', difference(newRoutes, oldRoutes).map(key => describe(key, b)), 'added')
    group('移除连线', difference(oldRoutes, newRoutes).map(key => describe(key, a)), 'removed')
  } else {
    const lines = (s: string) => s.split(/\r\n?|\n/).filter(line => line.trim())
    group('新增源码', difference(lines(after), lines(before)), 'added')
    group('移除源码', difference(lines(before), lines(after)), 'removed')
  }
  return { before, after, groups, partial: !comparable || a.partial || b.partial }
}
