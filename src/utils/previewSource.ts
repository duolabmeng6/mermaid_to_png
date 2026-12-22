import { flowchartLabelRanges, locateFlowchartEdge } from './editFlowchartNode'
import { mindmapSourceOffset } from './editMindmapNode'
import { edgeAtPointer } from './previewEdges'

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()

// Mermaid draws ER cells as separate text elements over a shared row background.
function entityLine(lines: string[], group: Element, y: number) {
  const name = group.getAttribute('data-id') ?? group.id.split('-entity-').slice(1).join('-entity-').replace(/-\d+$/, '')
  const header = lines.findIndex(line => line.match(/^\s*("[^"]+"|[^\s[{]+)\s*(?:\[.*?\])?\s*\{/)?.[1]?.replaceAll('"', '') === name)
  if (header < 0) return
  const rows = [...group.querySelectorAll('.row-rect-odd, .row-rect-even')]
  const index = rows.findIndex(row => {
    const rect = row.getBoundingClientRect()
    return y >= rect.top && y <= rect.bottom
  })
  if (index < 0) return header + 1
  let n = 0
  for (let i = header + 1; i < lines.length && !/^\s*}/.test(lines[i]); i++) {
    if (lines[i].trim() && n++ === index) return i + 1
  }
}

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

// One-based line inside the currently rendered block. Never guess between identical labels.
export function previewSourceLine(source: string, event: MouseEvent, nodeId?: string, target = event.target) {
  if (!(target instanceof Element) || !target.closest('.diagram svg')) return
  if (/^json\s/i.test(source)) return Number(target.closest('[data-json-line]')?.getAttribute('data-json-line')) || undefined
  const edge = edgeAtPointer(event)
  if (edge) return locateFlowchartEdge(source, edge.edge)
  if (nodeId) {
    const offset = /^\s*mindmap\b/m.test(source) ? mindmapSourceOffset(source, nodeId)
      : flowchartLabelRanges(source, new Set([nodeId])).get(nodeId)?.start
    if (offset != null) return source.slice(0, offset).split('\n').length
  }
  const lines = source.split('\n').map(line => /^\s*%%/.test(line) ? '' : clean(line))
  const entity = target.closest('g.node[id*="-entity-"], svg.erDiagram g.node[data-id]')
  if (entity) {
    const row = entityLine(lines, entity, event.clientY)
    if (row) return row
  }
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
