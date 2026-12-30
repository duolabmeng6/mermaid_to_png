import { flowchartForms, flowchartStructure, isFlowchartSource } from './editFlowchartNode'
import { extractMermaidBlocks, type MermaidBlock } from './extractMermaidBlocks'
import { scanMermaidSourceLines } from './mermaidSourceLines'

type Mark = 'added' | 'removed' | 'changed'
interface Change { kind: Mark; text: string; id: string; to?: string; before?: number; after?: number }

export function pairedFlows(left: string, right: string) {
  const a = extractMermaidBlocks(left), b = extractMermaidBlocks(right)
  const titles = (blocks: MermaidBlock[]) => {
    const map = new Map<string, number>()
    blocks.forEach(({ title }, i) => { if (title) map.set(title, map.has(title) ? -1 : i) })
    return map
  }
  const oldTitles = titles(a), newTitles = titles(b)
  return a.flatMap(({ title, code }, i) => {
    if (!isFlowchartSource(code)) return []
    const match = title && oldTitles.get(title) === i ? newTitles.get(title) : undefined
    const j = match !== undefined && match >= 0 ? match : i
    const other = b[j]
    if (!other || !isFlowchartSource(other.code)) return []
    if ((a.length > 1 || b.length > 1) && title !== other.title) return []
    return [{ before: code, after: other.code, name: title || '第 ' + (i + 1) + ' 张图', index: i }]
  })
}

export type DiagramGraph = Omit<ReturnType<typeof flowchartStructure>, 'decisions'>

function side(input: string | DiagramGraph) {
  const source = typeof input === 'string' ? input : ''
  const graph = typeof input === 'string' ? flowchartStructure(input) : input
  const forms = source ? flowchartForms(source) : new Map<string, string>()
  const paint = new Map<number, string>()
  for (const line of source ? scanMermaidSourceLines(source) : []) for (const segment of line.segments) {
    const rule = segment.trim().match(/^(style|linkStyle|class)\s+(\S+)\s+(.+)$/)
    if (!rule) continue
    for (const id of rule[2].split(',')) {
      if (rule[1] === 'linkStyle') {
        const key = Number(id)
        paint.set(key, (paint.get(key) ?? '') + '\n' + rule[3])
      } else if (forms.has(id)) forms.set(id, forms.get(id) + '\n' + rule[1] + ' ' + rule[3])
    }
  }
  const edges = graph.edges.map(({ from, to, label, arrow }, i) => ({
    pair: JSON.stringify([from, to]), spec: JSON.stringify([from, to, label, arrow, paint.get(i)]), i,
  }))
  return { graph, forms, edges, nodes: new Map<string, Mark>(), links: new Map<number, Mark>() }
}

export function compareFlows(original: string | DiagramGraph, proposed: string | DiagramGraph) {
  const before = side(original), after = side(proposed)
  const changes: Change[] = []
  const a = before.graph, b = after.graph
  for (const [id, label] of a.labels) {
    if (!b.labels.has(id)) {
      before.nodes.set(id, 'removed')
      changes.push({ id, kind: 'removed', text: label })
    } else if (b.labels.get(id) !== label || before.forms.get(id) !== after.forms.get(id)) {
      before.nodes.set(id, 'changed')
      after.nodes.set(id, 'changed')
      changes.push({ id, kind: 'changed', text: label !== b.labels.get(id)
        ? label + ' → ' + b.labels.get(id) : label + ' · 外观' })
    }
  }
  for (const [id, label] of b.labels) if (!a.labels.has(id)) {
    after.nodes.set(id, 'added')
    changes.push({ id, kind: 'added', text: label })
  }

  // Preserve exact matches first so reordering or repeated links do not
  // turn into spurious modifications. Then pair remaining parallel edges.
  const available = new Set(after.edges.map(e => e.i))
  function buckets(key: 'pair' | 'spec') {
    const by = new Map<string, number[]>()
    for (let i = after.edges.length - 1; i >= 0; i--) if (available.has(i)) {
      const value = after.edges[i][key]
      if (!by.has(value)) by.set(value, [])
      by.get(value)!.push(i)
    }
    return by
  }
  // Identical parallel edges keep their own positions when only one is painted.
  const pending = before.edges.filter(({ i, spec }) =>
    after.edges[i]?.spec !== spec || !available.delete(i))
  const specs = buckets('spec')
  const left = pending.filter(({ spec }) => {
    const j = specs.get(spec)?.pop()
    return j === undefined || !available.delete(j)
  })
  const pairs = buckets('pair')
  function describe(graph: DiagramGraph, i: number) {
    const { from, to, label, arrow } = graph.edges[i]
    return [graph.labels.get(from), arrow === '-->' ? '→' : arrow, graph.labels.get(to), label && '（' + label + '）'].filter(Boolean).join(' ')
  }
  function wire(kind: Mark, graph: DiagramGraph, i: number, old?: number) {
    const { from, to, arrow, label } = graph.edges[i]
    let text = describe(graph, i)
    if (old !== undefined) text = arrow === a.edges[old].arrow && label === a.edges[old].label
      ? text + ' · 外观' : describe(a, old) + ' 改为 ' + text
    changes.push({ id: from, to, kind, text, before: kind === 'removed' ? i : old, after: kind === 'removed' ? undefined : i })
  }
  for (const { pair, i } of left) {
    const j = pairs.get(pair)?.pop()
    if (j === undefined) {
      before.links.set(i, 'removed')
      wire('removed', a, i)
    } else {
      available.delete(j)
      before.links.set(i, 'changed')
      after.links.set(j, 'changed')
      wire('changed', b, j, i)
    }
  }
  for (const i of available) {
    after.links.set(i, 'added')
    wire('added', b, i)
  }
  const counts = { added: 0, removed: 0, changed: 0 }
  const steps = { ...counts }, connections = { ...counts }
  for (const change of changes) {
    const group = change.to ? connections : steps
    group[change.kind]++
    counts[change.kind]++
  }
  return { before, after, changes, counts, steps, connections }
}
