import { getFlowchartEdgeFromDomId, type FlowchartEdge } from './editFlowchartNode'

export interface EdgeTarget {
  edge: FlowchartEdge
  element: SVGElement
  anchor: SVGElement
  wire: SVGPathElement
}

// All three SVG targets share the same source occurrence. Replacing a diagram
// releases its entries without a second scan to remove interaction metadata.
const targets = new WeakMap<SVGElement, EdgeTarget>()

export function prepareEditableEdges(diagram: HTMLElement, ids: ReadonlyMap<string, SVGGElement | null>, caption: (id: string) => string) {
  const labels = new Map<string, { label: SVGGElement; text: string }>()
  for (const label of diagram.querySelectorAll<SVGGElement>('.edgeLabel .label[data-id], .edgeLabel[data-id]')) {
    const anchor = label.closest<SVGGElement>('g.edgeLabel') ?? label
    const text = anchor.textContent?.trim()
    if (text) labels.set(label.getAttribute('data-id')!, { label: anchor, text })
  }
  const handle = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  handle.classList.add('edge-hit-area')
  handle.tabIndex = 0
  handle.setAttribute('role', 'button')
  type Wire = { path: SVGPathElement; edge: FlowchartEdge; id: string }
  const groups = new Map<string, Wire[]>()
  const paths = diagram.querySelectorAll<SVGPathElement>('path.flowchart-link[id], g.edge.flowchart-link[data-id] > path:not(.marker):not(.edge-step-highlight)')
  for (const path of paths) {
    const parent = path.parentElement
    let id = path.getAttribute('data-id') || path.id
    if (!id) {
      id = parent?.getAttribute('data-id') ?? ''
      path.setAttribute('data-id', id)
    }
    const edge = getFlowchartEdgeFromDomId(id, ids, parent?.getAttribute('data-ast') ?? undefined)
    if (!edge) continue
    const pair = edge.fromNodeId + '\0' + edge.toNodeId
    const group = groups.get(pair)
    const wire = { path, edge, id }
    if (group) group.push(wire)
    else groups.set(pair, [wire])
  }
  // Paint order can differ from source order. Older SVGs only expose a numeric suffix.
  const order = ({ id, edge }: Wire) => edge.occurrence ?? Number(/(\d+)$/.exec(id)?.[1])
  for (const group of groups.values()) {
    if (group.length > 1) {
      group.sort((a, b) => order(a) - order(b))
      if (new Set(group.map(order)).size !== group.length) continue
    }
    if (group.some(({ edge }, i) => (edge.occurrence ?? i) !== i)) continue
    for (let occurrence = 0; occurrence < group.length; occurrence++) {
      const { path, edge, id } = group[occurrence]
      edge.occurrence = occurrence
      edge.parallelCount = group.length
      edge.renderedCount = paths.length
      const hit = handle.cloneNode() as SVGPathElement
      hit.setAttribute('d', path.getAttribute('d') ?? '')
      if (path.hasAttribute('transform')) hit.setAttribute('transform', path.getAttribute('transform')!)
      const count = group.length > 1 ? '；第 ' + (occurrence + 1) + ' 条同向连线' : ''
      const { label, text } = labels.get(id) ?? labels.get(path.id) ?? {}
      const route = caption(edge.fromNodeId) + ' 到 ' + caption(edge.toNodeId) + count
      hit.setAttribute('aria-label', '连线：' + route + (text ? '，' + text : ''))
      path.classList.add('is-edge-editable')
      path.after(hit)
      const target = { edge, element: hit, wire: hit, anchor: label ?? path }
      targets.set(path, target)
      targets.set(hit, target)
      if (!label) continue
      label.classList.add('is-edge-label-editable')
      label.setAttribute('role', 'button')
      label.tabIndex = 0
      label.setAttribute('aria-label', '编辑连线文字：' + text + '（' + route + '）')
      targets.set(label, { ...target, element: label })
    }
  }
}

export function getEditableEdge(target: EventTarget | null) {
  if (!(target instanceof SVGElement)) return
  return targets.get(target.closest<SVGElement>('g.is-edge-label-editable') ?? target)
}

export function findEditableEdge(diagram: HTMLElement, edge: FlowchartEdge) {
  for (const hit of diagram.querySelectorAll<SVGPathElement>('path.edge-hit-area')) {
    const target = targets.get(hit)
    if (target && target.edge.fromNodeId === edge.fromNodeId && target.edge.toNodeId === edge.toNodeId &&
        target.edge.occurrence === edge.occurrence) return target
  }
}

/** Let the browser hit-test transformed SVG strokes. Only resolve distance if
 * multiple 20px hit areas overlap, e.g. parallel edges on a reduced preview. */
export function edgeAtPointer(event: MouseEvent) {
  const direct = getEditableEdge(event.target)
  if (!direct || !(direct.element instanceof SVGPathElement)) return direct
  const { clientX: x, clientY: y } = event
  const hits = document.elementsFromPoint(x, y).filter((el): el is SVGPathElement =>
    el instanceof SVGPathElement && targets.get(el)?.element === el)
  if (hits.length < 2) return direct
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return direct
  context.lineCap = 'round'
  let nearest = direct
  let best = 10
  for (const hit of hits) {
    const matrix = hit.getScreenCTM()
    if (!matrix) continue
    const local = new DOMPoint(x, y).matrixTransform(matrix.inverse())
    const scale = Math.hypot(matrix.a, matrix.b)
    const path = new Path2D(hit.getAttribute('d')!)
    const within = (radius: number) => {
      context.lineWidth = 2 * radius / scale
      return context.isPointInStroke(path, local.x, local.y)
    }
    if (!within(best)) continue
    let low = 0
    while (best - low > 0.125) {
      const mid = (low + best) / 2
      if (within(mid)) best = mid
      else low = mid
    }
    nearest = targets.get(hit)!
    if (best <= 0.125) break
  }
  return nearest
}
