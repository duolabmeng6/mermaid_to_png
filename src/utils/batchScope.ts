import type { MermaidBlock } from './extractMermaidBlocks'
import { expandAllMindmapBranches, getMindmapNodeStructure, isMindmapSource } from './editMindmapNode'

export type DiagramScope = 'visible' | 'full'
export interface ChartView {
  source: string
  view: string
  scope: DiagramScope
}

// Keep the original block for numbering and retry checks. Export only the
// exact source that corresponds to the counts shown in the confirmation.
export function batchItem(block: MermaidBlock, index: number, saved?: ChartView) {
  const current = saved?.source === block.code ? saved : undefined
  const visible = current?.view ?? block.code
  const mindmap = isMindmapSource(visible)
  const folded = mindmap && visible.includes('mermaid-image-studio:fold:')
  const full = folded ? expandAllMindmapBranches(visible) : visible
  const count = mindmap ? getMindmapNodeStructure(visible).length : undefined
  const total = full && full !== visible ? getMindmapNodeStructure(full).length : count
  return {
    index, title: block.title || '第 ' + (index + 1) + ' 张图', visible, full, count, total,
    review: full !== visible || visible !== block.code,
    expanded: !!full && full !== visible && current?.scope === 'full',
  }
}
export type BatchItem = ReturnType<typeof batchItem>
