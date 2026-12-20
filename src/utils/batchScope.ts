import type { MermaidBlock } from './extractMermaidBlocks'
import { persistMindmapEdit } from './mindmapView'
import { expandAllMindmapBranches, getMindmapNodeStructure, isMindmapSource } from './editMindmapNode'

export type DiagramScope = 'visible' | 'full'
export interface ChartView {
  source: string
  view: string
  scope: DiagramScope
}

// A local view is never part of the Markdown. Follow the same chart when other
// blocks move. Distinguish equal sources by heading, then by occurrence.
export function moveChartViews(
  views: Map<number, ChartView>, before: MermaidBlock[], after: MermaidBlock[], edited?: number,
) {
  const result = new Map<number, ChartView>()
  const sources = new Set(Array.from(views.values(), item => item.source))
  function positions(blocks: MermaidBlock[]) {
    const bySource = new Map<string, number[]>()
    blocks.forEach(({ code }, i) => {
      if (!sources.has(code)) return
      const group = bySource.get(code)
      if (group) group.push(i)
      else bySource.set(code, [i])
    })
    return bySource
  }
  const old = positions(before)
  for (const [source, next] of positions(after)) {
    const prev = old.get(source)
    if (!prev) continue
    if (prev.length === 1 && next.length === 1) {
      const item = views.get(prev[0])
      if (item?.source === source) result.set(next[0], item)
      continue
    }
    const byHeading = new Map<string | null, number[]>()
    for (let j = next.length - 1; j >= 0; j--) {
      const title = after[next[j]].title
      const group = byHeading.get(title)
      if (group) group.push(next[j])
      else byHeading.set(title, [next[j]])
    }
    for (const i of prev) {
      const match = byHeading.get(before[i].title)?.pop()
      const item = views.get(i)
      if (match !== undefined && item?.source === source) result.set(match, item)
    }
  }

  // Rebuild folds on a local edit of the chart itself. Never render the old
  // code over an updated chart or a replacement at its former position.
  if (edited !== undefined && before.length === after.length && !result.has(edited)) {
    const item = views.get(edited)
    const block = after[edited]
    if (item && block && item.source === before[edited].code && before[edited].title === block.title &&
      !Array.from(result.values()).includes(item) && isMindmapSource(block.code)) {
      const view = item.view === item.source ? block.code : persistMindmapEdit(item.view, block.code)
      if (view && (view !== block.code || view.includes('mermaid-image-studio:fold:'))) {
        result.set(edited, { source: block.code, view, scope: item.scope })
      }
    }
  }
  return result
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
