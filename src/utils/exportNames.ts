import type { MermaidBlock } from './extractMermaidBlocks'

const forbidden = /[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu
const suffix = /(?:\.(?:png|svg|zip))+$/i
const device = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i

/** Leave room for the extension, including on byte-limited file systems. */
export function downloadBase(text: string, fallback = '图表', limit = 220) {
  const clean = text.replace(forbidden, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').replace(suffix, '')
  let size = 0
  let name = ''
  for (const ch of clean) {
    const cp = ch.codePointAt(0)!
    size += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4
    if (size > limit) break
    name += cp >= 0xd800 && cp <= 0xdfff ? '-' : ch
  }
  name = name.replace(/[. ]+$/, '').replace(/^\.+/, '').trim()
  if (!name) return fallback
  return device.test(name) ? '_' + name : name
}

export function diagramName(title: string, block: string | null, index: number, count: number) {
  if (count <= 1) return downloadBase(title)
  const prefix = downloadBase(title, '图表', 112) + '-' + String(index + 1).padStart(2, '0')
  return block?.trim() ? prefix + '-' + downloadBase(block, '图表', 104) : prefix
}

export interface BatchFailure { index: number; title: string | null; message: string }
export interface BatchReport { blocks: MermaidBlock[]; failures: BatchFailure[] }

// Keep original numbering. A repeated heading alone cannot identify a chart
// if a successful sibling with the same heading was also moved or replaced.
export function canRetryBatch(report: BatchReport, current: MermaidBlock[]) {
  if (report.blocks.length !== current.length) return false
  const indices = new Set(report.failures.map(failure => failure.index))
  const titles = new Set(report.failures.map(failure => failure.title))
  return report.blocks.every(({ title, code }, i) =>
    current[i].title === title && (indices.has(i) || !titles.has(title) || current[i].code === code))
}
