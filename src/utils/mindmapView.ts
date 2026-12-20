import {
  expandAllMindmapBranches, getMindmapFoldedCounts, getMindmapNodeStructure,
  toggleMindmapBranch, type MindmapNodeSummary,
} from './editMindmapNode'

// Mermaid assigns node ids in visible preorder. A folded node occupies just
// one such slot regardless of the number of (possibly nested) hidden nodes.
function visibleIndices(source: string, tree: MindmapNodeSummary[]) {
  const folded = getMindmapFoldedCounts(source)
  const indices: number[] = []
  for (let i = 0; i < tree.length;) {
    const step = folded.has(indices.length) ? tree[i].subtreeSize : 1
    indices.push(i)
    i += step
  }
  return { indices, folded }
}

export function revealMindmapNode(source: string, target: number) {
  const full = expandAllMindmapBranches(source)
  if (full === null) return null
  const tree = getMindmapNodeStructure(full)
  if (!tree[target]) return null
  for (let depth = 0; depth <= tree[target].depth; depth++) {
    const { indices } = visibleIndices(source, tree)
    let index = indices.length - 1
    while (index > 0 && indices[index] > target) index--
    if (indices[index] === target) return { source, id: 'node_' + index }
    const opened = toggleMindmapBranch(source, index)
    if (!opened || opened === source) return null
    source = opened
  }
  return null
}

// A label edit preserves the position of every node. Two changed labels
// could instead be a reorder, in which case positional IDs aren't reliable.
export function hasStableMindmapOrder(before: MindmapNodeSummary[], after: MindmapNodeSummary[]) {
  if (before.length !== after.length) return false
  let changes = 0
  for (const [i, node] of before.entries()) {
    if (node.parentIndex !== after[i].parentIndex) return false
    if (node.label !== after[i].label && ++changes > 1) return false
  }
  return true
}

// Keep the document's shared folds when editing a local view. Process
// inner folds first so the original preorder indices remain valid.
export function persistMindmapEdit(saved: string, edited: string) {
  const next = expandAllMindmapBranches(edited)
  if (next === null || !getMindmapFoldedCounts(saved).size) return next
  const previous = expandAllMindmapBranches(saved)
  if (previous === null) return null
  const before = getMindmapNodeStructure(previous)
  const after = getMindmapNodeStructure(next)
  const parents = new Set<number>()
  let view = saved
  while (view !== previous) {
    const { indices, folded } = visibleIndices(view, before)
    if (!folded.size) return null
    for (const index of [...folded.keys()].reverse()) {
      parents.add(indices[index])
      const opened = toggleMindmapBranch(view, index)
      if (!opened || opened === view) return null
      view = opened
    }
  }
  const sameOrder = hasStableMindmapOrder(before, after)
  const folds: number[] = []
  for (const index of parents) {
    // On a structural edit don't guess between identical labels. An
    // ambiguous branch remains expanded, with all its contents intact.
    const label = before[index]?.label
    const candidates = sameOrder ? [] : after.filter(node => node.label === label)
    const match = sameOrder ? after[index] : candidates.length === 1 &&
      before.filter(node => node.label === label).length === 1 ? candidates[0] : undefined
    if (match && match.subtreeSize > 1) folds.push(match.index)
  }
  let result = next
  for (const index of folds.sort((a, b) => b - a)) {
    const folded = toggleMindmapBranch(result, index)
    if (!folded) return null
    result = folded
  }
  return result
}
