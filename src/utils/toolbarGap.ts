type Rect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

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
