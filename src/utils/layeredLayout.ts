import type { LayoutEngine, LayoutModel } from '@mermaid-js/core/layout'

/** Mermaid 13's layered engine only reads the measured, plain-data graph.
 * Reuse the last placement for recolours and equal-size labels. Mermaid
 * still parses, measures and draws the new source with fresh SVG IDs. */
export function studioLayered(layered: LayoutEngine): LayoutEngine {
  let previous: { key: string; layout: LayoutModel } | undefined
  return (graph, context) => {
    const key = JSON.stringify(graph)
    if (previous?.key === key) return previous.layout
    const input = { ...graph, __studioKeepSiblingOrder: true }
    const layout = layered(input, context)
    previous = key.length <= 128_000 ? { key, layout } : undefined
    return layout
  }
}
