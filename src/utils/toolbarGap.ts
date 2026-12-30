export type Rect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>
export type Obstacle = Rect & { node?: Element }
const layouts = new WeakMap<SVGSVGElement, { frame: DOMRect; boxes: Obstacle[] }>()

// A render replaces the SVG. Scrolling translates every shape equally,
// so only a new SVG or zoom level needs fresh node and edge measurements.
export function diagramBounds(svg: SVGSVGElement | null, wires = false) {
  if (!svg) return []
  const frame = svg.getBoundingClientRect()
  let layout = layouts.get(svg)
  if (!layout || frame.width !== layout.frame.width || frame.height !== layout.frame.height) {
    const boxes = Array.from(svg.querySelectorAll('g.is-node-editable, g.edgeLabel, path.edge-hit-area'), node => {
      const { left, top, right, bottom } = node.getBoundingClientRect()
      return { node, left, top, right, bottom }
    })
    layout = { frame, boxes }
    if (svg.querySelector('g.is-node-editable')) layouts.set(svg, layout)
  }
  const dx = frame.x - layout.frame.x, dy = frame.y - layout.frame.y
  const boxes = wires ? layout.boxes : layout.boxes.filter(box => box.node?.localName !== 'path')
  return dx || dy ? boxes.map(({ node, left, top, right, bottom }) =>
    ({ node, left: left + dx, top: top + dy, right: right + dx, bottom: bottom + dy })) : boxes
}

export function coveredArea(box: Rect, x: number, y: number, width: number, height: number, pad = 6) {
  return Math.max(0, Math.min(x + width + pad, box.right) - Math.max(x - pad, box.left)) *
    Math.max(0, Math.min(y + height + pad, box.bottom) - Math.max(y - pad, box.top))
}

// Only needed when all the nearby positions cover text. Sweep the occupied
// vertical intervals once per distinct column, using cached viewport bounds.
export function toolbarGap(
  anchor: Rect, frame: Rect, width: number, height: number, columns: number[], obstacles: Rect[],
) {
  const pad = 4
  const mid = (anchor.left + anchor.right) / 2
  const rows = obstacles.filter(r => r.bottom > frame.top && r.top < frame.bottom && r.left < frame.right && r.right > frame.left)
    .sort((a, b) => a.top - b.top)
  let best: { x: number; y: number; distance: number } | undefined
  for (const x of new Set(columns)) {
    if (x < frame.left + pad || x + width > frame.right - pad) continue
    let top = frame.top + pad
    const consider = (bottom: number) => {
      if (bottom - top < height) return
      const y = Math.min(Math.max(top, anchor.top - height - 10), bottom - height)
      const away = Math.max(0, y - anchor.bottom, anchor.top - y - height)
      const distance = away + Math.abs(mid - x - width / 2) / 3
      // Keep the bar close to its node even on a dense, very tall graph.
      if (away <= 4 * height && (!best || distance < best.distance)) best = { x, y, distance }
    }
    for (const row of rows) {
      if (row.left >= x + width + pad || row.right <= x - pad) continue
      consider(row.top - pad)
      top = Math.max(top, row.bottom + pad)
    }
    consider(frame.bottom - pad)
  }
  return best
}
