import { isEditableFlowchartNodeId, scanMermaidSourceLines } from './mermaidSourceLines'
import { flowchartLabelRanges, isFlowchartSource } from './editFlowchartNode'

export interface NodeAppearance { fill: string; stroke: string; color: string; strokeWidth: number; fontSize: number }
export type NodeStyle = Partial<NodeAppearance>
export type NodeStyleChange = NodeStyle | 'resetColors' | null
export const nodeSizeLimits = { strokeWidth: { min: 1, max: 6 }, fontSize: { min: 10, max: 48 } }
const START = '%% mermaid-image-studio:node-appearance:v1'
const PARTIAL = '%% mermaid-image-studio:node-appearance:v2'
const END = '%% mermaid-image-studio:node-appearance:end'
const colorPattern = /^#[0-9a-f]{6}$/i
const properties = { fill: 'fill', stroke: 'stroke', color: 'color', strokeWidth: 'stroke-width', fontSize: 'font-size' }
const keys = Object.keys(properties) as (keyof NodeAppearance)[]

function valid(style: NodeStyle) {
  const entries = Object.entries(style)
  return entries.length > 0 && entries.every(([key, value]) => {
    if (key === 'strokeWidth' || key === 'fontSize') {
      const { min, max } = nodeSizeLimits[key]
      return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    }
    return (key === 'fill' || key === 'stroke' || key === 'color') && typeof value === 'string' && colorPattern.test(value)
  })
}

function declarations(style: NodeStyle) {
  return keys.filter(key => style[key] !== undefined).map(key =>
    properties[key] + ':' + style[key] + (typeof style[key] === 'number' ? 'px' : '')).join(',')
}

// Older blocks always contained all five fields. Never claim a hand-edited
// or incomplete v1 block as a set of partial overrides.
function parseStyle(line: string, partial: boolean) {
  const match = /^style (\S+) (.+)$/i.exec(line)
  if (!match || !isEditableFlowchartNodeId(match[1])) return
  const style: NodeStyle = {}
  for (const rule of match[2].split(',')) {
    const [name, value] = rule.split(':')
    const key = keys.find(k => properties[k] === name)
    if (!key || !value) return
    if (key === 'fontSize' || key === 'strokeWidth') style[key] = parseInt(value, 10)
    else style[key] = value
  }
  if (!partial && Object.keys(style).length !== keys.length) return
  if (!valid(style) || declarations(style) !== match[2]) return
  return { id: match[1], style }
}

function readBlock(source: string) {
  const ending = source.match(/\r\n|\n|\r/)?.[0] ?? '\n'
  const styles = new Map<string, NodeStyle>()
  if (!source.includes(START) && !source.includes(PARTIAL)) return { base: source, styles, ending }
  const lines = scanMermaidSourceLines(source)
  const removals: Array<{ start: number; end: number }> = []
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const partial = line.content === PARTIAL
    if (line.protected || (!partial && line.content !== START)) continue
    const values = new Map<string, NodeStyle>()
    let cursor = index + 1
    for (; cursor < lines.length; cursor++) {
      const item = lines[cursor]
      if (!item.protected && item.content === END) break
      const parsed = parseStyle(item.content, partial)
      if (!parsed) break
      values.set(parsed.id, parsed.style)
    }
    if (!lines[cursor] || lines[cursor].protected || lines[cursor].content !== END) continue
    for (const [id, value] of values) styles.set(id, value)
    const preceding = source.slice(0, line.start).match(/(?:\r\n|\r|\n)$/)?.[0].length ?? 0
    removals.push({ start: line.start - preceding, end: lines[cursor].end })
    index = cursor
  }
  let base = source
  for (const range of removals.reverse()) base = base.slice(0, range.start) + base.slice(range.end)
  return { base, styles, ending }
}

export function readNodeAppearance(source: string, nodeId: string): NodeStyle | null {
  return readBlock(source).styles.get(nodeId) ?? null
}

export function hasNodeAppearance(source: string, nodeIds: string[], colorsOnly = false) {
  const { styles } = readBlock(source)
  return nodeIds.some(id => {
    const style = styles.get(id)
    return style && (!colorsOnly || style.fill || style.stroke || style.color)
  })
}

/** Preserve user-authored directives. Only replace recognized app-owned blocks outside labels and frontmatter. */
export function updateNodeAppearance(source: string, nodeIds: string[], appearance: NodeStyleChange): string | null {
  if (!isFlowchartSource(source) || !nodeIds.length || (appearance !== null && appearance !== 'resetColors' && !valid(appearance))) return null
  const ids = new Set(nodeIds)
  if (flowchartLabelRanges(source, ids).size !== ids.size) return null
  const { base, styles, ending } = readBlock(source)
  for (const id of ids) {
    if (appearance === null) styles.delete(id)
    else if (appearance === 'resetColors') {
      const style = styles.get(id)
      if (!style) continue
      delete style.fill
      delete style.stroke
      delete style.color
      if (!Object.keys(style).length) styles.delete(id)
    } else styles.set(id, { ...styles.get(id), ...appearance })
  }
  return writeBlock({ base, styles, ending })
}

export function restoreNodeAppearances(original: string, generated: string, fromScratch: boolean) {
  const local = readBlock(original)
  const target = readBlock(generated)
  const matches = !fromScratch && local.styles.size
    ? flowchartLabelRanges(generated, new Set(local.styles.keys())) : new Map()
  for (const [id, value] of local.styles) if (matches.has(id)) target.styles.set(id, value)
  return { kept: matches.size, total: local.styles.size,
    source: matches.size ? writeBlock(target) : generated, oldBase: local.base, newBase: target.base }
}

function writeBlock({ base, styles, ending }: ReturnType<typeof readBlock>) {
  if (!styles.size) return base
  const partial = [...styles.values()].some(style => Object.keys(style).length < keys.length)
  const lines = [...styles].map(([id, style]) => 'style ' + id + ' ' + declarations(style))
  return [base, partial ? PARTIAL : START, ...lines, END].join(ending)
}
