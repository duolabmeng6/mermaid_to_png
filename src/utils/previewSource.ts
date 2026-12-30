import type { Range, SymbolOccurrence } from '@mermaid-js/core/parser-kit'
import { locateFlowchartEdge } from './editFlowchartNode'
import { countBreaks } from './extractMermaidBlocks'
import { edgeAtPointer } from './previewEdges'

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()

function labelLine(lines: string[], label: string) {
  if (!label) return
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const token = new RegExp('(?:^|[^a-zA-Z0-9_])' + escaped + '(?![a-zA-Z0-9_])')
  const candidates: number[] = []
  lines.forEach((line, i) => { if (token.test(line)) candidates.push(i + 1) })
  if (candidates.length === 1) return candidates[0]
  const definitions = candidates.filter(i => /^(?:actor|participant|class|state|branch|section|service|set|requirement|element|anchor|component)\s/.test(lines[i - 1]))
  if (definitions.length === 1) return definitions[0]
}

export type SourceSpan = Range & { symbols?: readonly SymbolOccurrence[] }

export function sourceSpan(hit: Element | null, ranges?: ReadonlyMap<string, SourceSpan>) {
  if (!ranges || !hit) return
  let ast = hit.closest('[data-ast]')?.getAttribute('data-ast')
  // Gantt labels and relationship captions are painted separately from the
  // shape. A unique data-id joins them without relying on text or row order.
  if (!ast) {
    const id = hit.closest('[data-id]')?.getAttribute('data-id')
    const shapes = id && hit.closest('svg')?.querySelectorAll('[data-ast][data-id="' + CSS.escape(id) + '"]')
    if (shapes && shapes.length === 1) ast = shapes[0].getAttribute('data-ast')
  }
  return ast ? ranges.get(ast) : undefined
}

export const lineAtOffset = (source: string, offset: number) => countBreaks(source.slice(0, offset)) + 1

// One-based line inside the currently rendered block. Never guess between identical labels.
export function previewSourceLine(source: string, event: MouseEvent, nodeOffset?: number, target = event.target) {
  if (nodeOffset !== undefined) return lineAtOffset(source, nodeOffset)
  if (!(target instanceof Element) || !target.closest('.diagram svg')) return
  if (/^json\s/i.test(source)) return Number(target.closest('[data-json-line]')?.getAttribute('data-json-line')) || undefined
  const edge = edgeAtPointer(event)
  if (edge) return locateFlowchartEdge(source, edge.edge)
  const lines = source.split('\n').map(line => /^\s*%%/.test(line) ? '' : clean(line))
  const group = target.closest('g.node, g.cluster, g.edgeLabel, g.task') ?? target.closest('g')
  const direct = target.closest('tspan, text, foreignObject')
  const text = direct ?? group?.querySelector(':scope > text, :scope > .label text')
  if (!text) return
  if (/^sankey-beta/m.test(source)) {
    const identity = text.getAttribute('data-id')
    return labelLine(lines, identity?.startsWith('node:') ? identity.slice(5) : text.textContent?.split('\n')[0].trim() ?? '')
  }
  const label = clean(text.textContent ?? '')
  if (text.matches('.cynefinDomainLabel')) return labelLine(lines, label.toLowerCase())
  const line = labelLine(lines, label)
  if (line) return line
  // Legends and numbered messages include generated values.
  const plain = label.replace(/^\d+:\s*/, '').replace(/\s*\[\d+(?:\.\d+)?\]$/, '')
  if (plain !== label) return labelLine(lines, plain)
}
