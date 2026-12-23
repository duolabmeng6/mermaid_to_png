// The legacy engines live on isolated test servers, never in the product.
const v13 = process.env.STUDIO_V13_URL || 'http://127.0.0.1:5429/layout-bench.html'
export const engines = {
  dagre11: { url: process.env.STUDIO_V11_URL || 'http://127.0.0.1:5428/layout-bench.html', mode: 'dagre' },
  layered13: { url: v13, mode: 'layered' },
  studio13: { url: v13, mode: 'studio' },
  elk13: { url: v13, mode: 'elk' },
  current13: { url: process.env.STUDIO_CURRENT_URL || 'http://127.0.0.1:5173/scripts/layout-v13/current.html', mode: 'studio' },
}

export function median(values) {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}
