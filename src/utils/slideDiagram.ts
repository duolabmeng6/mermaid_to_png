import { flowchartForms } from './editFlowchartNode'
import { measureDiagram, pageBounds, type Bounds, type OfficeDiagram, type OfficeEdge } from './officeDiagram'

export type Figure = 'rect' | 'ellipse' | 'diamond' | 'roundRect' | 'hexagon' | 'can' | 'parallelogram' | 'flowChartPredefinedProcess'
export interface SlideBox extends Bounds {
  text: string
  figure: Figure
  fill: string
  stroke: string
  color: string
  font: number
  bold?: boolean
  align?: 'left'
}
export interface Point { x: number; y: number }
export interface SlideLink extends OfficeEdge {
  points: Point[]
  color: string
  dash: boolean
  weight: number
}
export interface SlideDrawing { frames: SlideBox[]; nodes: SlideBox[]; links: SlideLink[]; labels: SlideBox[] }

function color(value?: string) {
  if (!value || value === 'none' || value === 'transparent' || value.endsWith(', 0)')) return ''
  const rgb = value.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  return rgb ? rgb.slice(1).map(n => (+n).toString(16).padStart(2,'0')).join('').toUpperCase() : ''
}

function figureFor(open: string, el?: Element): Figure {
  if (open === '{') return 'diamond'
  if (open === '{{') return 'hexagon'
  if (open === '[(') return 'can'
  if (open === '[[') return 'flowChartPredefinedProcess'
  if (open.startsWith('[/') || open.startsWith('[\\')) return 'parallelogram'
  if (open.startsWith('((') || el?.matches('circle,ellipse')) return 'ellipse'
  if (open.startsWith('(') || el?.matches('path.node-bkg') || Number(el?.getAttribute('rx'))) return 'roundRect'
  return 'rect'
}

function block(bounds: Bounds, group: SVGGElement, label: string, form: string): SlideBox {
  const body = group.querySelector('.node-bkg,rect,ellipse,circle,polygon,path')
  const style = body && getComputedStyle(body)
  const text = group.querySelector('text')
  const ink = text && getComputedStyle(text)
  // The text may contain tspans (line breaks) and encoded punctuation.
  const lines = text?.querySelectorAll(':scope > tspan')
  const shown = lines?.length && Array.from(lines).every(line => line.hasAttribute('x'))
    ? Array.from(lines, span => span.textContent ?? '').join('\n') : text?.textContent
  return {
    ...bounds, text: shown?.trim() || label, figure: figureFor(form, body ?? undefined),
    fill: color(style?.fill), stroke: color(style?.stroke), color: color(ink?.fill) || '192541',
    font: parseFloat(ink?.fontSize || '') || 16, bold: Number(ink?.fontWeight) >= 600,
  }
}

// Keep the bends that route around other steps. Bound work on very long
// paths, and drop samples on straight lines to avoid huge editable objects.
function route(root: SVGSVGElement, path: SVGPathElement) {
  const matrix = path.getScreenCTM()
  const origin = root.getBoundingClientRect()
  const length = path.getTotalLength()
  if (!matrix || !length) return []
  const points: Point[] = []
  const count = Math.min(200, Math.max(2, Math.ceil(length / 5)))
  for (let i = 0; i <= count; i++) {
    const p = path.getPointAtLength(length * i / count).matrixTransform(matrix)
    const next = { x: p.x - origin.left, y: p.y - origin.top }
    const b = points.at(-1), a = points.at(-2)
    if (a && b) {
      const dx = next.x - a.x, dy = next.y - a.y
      if (Math.abs((b.x-a.x)*dy - (b.y-a.y)*dx) < .3 * Math.hypot(dx, dy)) points.pop()
    }
    points.push(next)
  }
  return points
}

// A second measurement is needed only when someone actually exports slides.
// This SVG is the isolated, cleaned output of officeDiagram, never a file.
export function slideDiagram(chart: OfficeDiagram, source: string): SlideDrawing | null {
  if (chart.kind === 'other') return null
  const root = new DOMParser().parseFromString(chart.svg, 'image/svg+xml').documentElement as unknown as SVGSVGElement
  return measureDiagram(root, () => {
    const forms = chart.kind === 'flow' ? flowchartForms(source) : new Map<string, string>()
    const indexed = <T extends SVGElement>(selector: string, field: 'item' | 'route') =>
      new Map(Array.from(root.querySelectorAll<T>(selector), el => [Number(el.dataset[field]), el]))
    const groups = indexed<SVGGElement>('g[data-item]', 'item')
    const paths = indexed<SVGElement>('g.edge[data-route],path[data-route]', 'route')
    const badges = indexed<SVGGElement>('g.edgeLabel[data-route]', 'route')
    const frames: SlideBox[] = []
    const nodes: SlideBox[] = [], labels: SlideBox[] = [], links: SlideLink[] = []
    for (const group of root.querySelectorAll<SVGGElement>('g.cluster')) {
      const rect = group.querySelector('rect'), name = group.querySelector('text')
      if (!rect) return null
      const frame = block(pageBounds(root,rect),group,'','')
      frames.push({ ...frame, text: '' })
      if (name) labels.push({ ...frame, ...pageBounds(root,name), stroke: '', fill: '' })
    }
    for (const [i,node] of chart.nodes.entries()) {
      const g = groups.get(i)
      if (!g) return null
      nodes.push(block(pageBounds(root, g), g, node.label, forms.get(g.dataset.id!) || ''))
    }
    for (const [i,edge] of chart.edges.entries()) {
      const el = paths.get(i)
      const path = el?.localName === 'path' ? el as SVGPathElement : el?.querySelector<SVGPathElement>('path:not(.marker)')
      if (!path) return null
      const points = route(root, path)
      if (!points.length) return null
      const style = getComputedStyle(path)
      const stroke = color(style.stroke) || '445779'
      const dash = !!style.strokeDasharray && style.strokeDasharray !== 'none'
      const arrow = edge.arrow ?? ''
      // Mermaid stops its line short to reserve a separate marker. Extend
      // the line so an Office arrowhead touches the target shape.
      const extend = (end: Point, prev: Point) => {
        const dx = end.x - prev.x, dy = end.y - prev.y, d = Math.hypot(dx,dy)
        if (d > 0) { end.x += dx * 7 / d; end.y += dy * 7 / d }
      }
      if (arrow.startsWith('<')) extend(points[0], points[1])
      if (arrow.endsWith('>')) extend(points.at(-1)!, points.at(-2)!)
      links.push({ ...edge, points, color: stroke, dash, weight: parseFloat(style.strokeWidth) || 1 })
      const badge = badges.get(i)
      if (badge && edge.label) labels.push(block(pageBounds(root, badge), badge, edge.label, ''))
      else if (edge.label) return null
    }
    return { frames, nodes, links, labels }
  })
}
