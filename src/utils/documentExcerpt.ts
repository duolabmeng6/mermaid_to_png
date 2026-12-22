import { flowchartStructure, isFlowchartSource } from './editFlowchartNode'
import { getMindmapNodeStructure, isMindmapSource } from './editMindmapNode'
import { scanMermaid } from './extractMermaidBlocks'

// The library lists topics, not a route: two adjacent names may be siblings.
// Bound the work per visible row and never count nodes in a truncated graph.
export function documentExcerpt(code: string, search = '') {
  const query = search.trim().toLowerCase()
  const offset = query ? code.toLowerCase().indexOf(query) : -1
  const sample = code.slice(0, 16384)
  if (!sample.trim() && code.length === sample.length) return '空白文档'
  const { blocks, open } = scanMermaid(sample)
  const complete = !open && sample.length === code.length
  const first = blocks[0]
  if (complete && blocks.length > 1 && offset < 0) {
    const titles = blocks.map(block => block.title).filter(Boolean).slice(0, 3)
    return [blocks.length + ' 张图', ...titles].join(' · ').slice(0, 100)
  }
  if (first) {
    const flow = isFlowchartSource(first.code)
    const mindmap = !flow && isMindmapSource(first.code)
    if (flow || mindmap) {
      const kind = flow ? '流程图' : '思维导图'
      if (complete && blocks.length === 1) {
        const graph = flow ? flowchartStructure(first.code) : null
        const names = graph
          ? [...graph.labels.values()]
          : getMindmapNodeStructure(first.code).map(node => node.label)
        if (!graph?.partial && names.length) {
          const matched = offset < 0 ? names : names.filter(name => name.toLowerCase().includes(query))
          if (matched.length) {
            const text = matched.slice(0, 3).join('、').replace(/\s+/g, ' ').trim()
            return names.length + ' 个节点 · ' + text.slice(0, 100) + (matched.length > 3 || text.length > 100 ? '…' : '')
          }
        }
      }
      if (offset < 0) return first.title ? kind + ' · ' + first.title : kind
    }
  }
  // Preserve source search, including exact syntax, node IDs and comments.
  const start = Math.max(0, offset - 12)
  return (start ? '…' : '') + code.slice(start, start + 100).replace(/\s+/g, ' ').trim()
}
