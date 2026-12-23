import type { LayoutEngine, LayoutGraph, LayoutModel } from '@mermaid-js/core/layout'

// In flat graphs layered resolves endpoints by declaration index. Keep every
// measured property and constraint. Groups can reference names elsewhere.
function geometry({ nodes, edges, ...options }: LayoutGraph) {
  if (options.groups.length || options.align || nodes.some(n => n.parent !== undefined)) return
  const index = new Map(nodes.map(({ id }, i) => [id, i]))
  if (index.size !== nodes.length || new Set(edges.map(e => e.id)).size !== edges.length) return
  return JSON.stringify([options, nodes.map(({ id, ...box }) => box),
    edges.map(({ id, source, target, ...wire }) => [index.get(source), index.get(target), wire])])
}

// Mermaid 13's layered engine returns both maps in declaration order.
function rename<T>(placed: Map<string, T>, items: { id: string }[]) {
  const values = placed.values()
  return new Map(items.map(({ id }) => [id, values.next().value!]))
}

const keyBudget = 128_000
type Placement = { key: string; shape?: string; layout: LayoutModel }

/** Share the key budget across two recent sizes. Always redraw the SVG. */
export function studioLayered(layered: LayoutEngine): LayoutEngine {
  let previous: Placement | undefined, alternate: Placement | undefined
  return (graph, context) => {
    const key = JSON.stringify(graph)
    if (previous?.key === key) return previous.layout
    if (alternate?.key === key) {
      [previous, alternate] = [alternate, previous]
      return previous.layout
    }
    const cacheable = key.length <= keyBudget
    const shape = cacheable ? geometry(graph) : undefined
    const input = { ...graph, __studioKeepSiblingOrder: true }
    const last = shape && previous?.shape === shape ? previous.layout : undefined
    const layout = last
      ? { ...last, nodes: rename(last.nodes, graph.nodes), edges: rename(last.edges, graph.edges) }
      : layered(input, context)
    alternate = previous && previous.key.length + key.length <= keyBudget ? previous : undefined
    previous = cacheable ? { key, shape, layout } : undefined
    return layout
  }
}
