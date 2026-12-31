import type { Ref } from 'vue'
import type { MermaidBlock } from '../utils/extractMermaidBlocks'
import * as flow from '../utils/editFlowchartNode'
import * as map from '../utils/editMindmapNode'
import { updateFlowchartNodeAnnotation, type NodeAnnotation } from '../utils/nodeAnnotation'
import { updateNodeAppearance, type NodeStyleChange } from '../utils/nodeAppearance'

export type DraftNode = { id: string; parent: string | null; source: string }
export type DiagramCommands = ReturnType<typeof diagramCommands>

interface Editor {
  view: Readonly<Ref<MermaidBlock | null>>
  draft: Ref<DraftNode | undefined>
  version: Readonly<Ref<number>>
  commit(block: MermaidBlock, next: string | null, error: string): boolean
  toast(message: string, type: 'error' | 'success', undoable?: boolean): void
  validate(next: string): Promise<unknown>
  locateEdge(edge: flow.FlowchartEdge): void
  cancelInsert(): void
  previewLine(line: number, keepFocus: boolean): void
  shareView(): void
  setView(source: string | null): void
}

// One command interface for pointer, keyboard and dialogs. Only the parent
// writes the document, so its stale-source, undo and local-fold checks apply to all.
export function diagramCommands({ view, draft, version, commit, toast, validate, ...navigation }: Editor) {
  const success = (text: string) => toast(text, 'success', true)
  function action<A extends unknown[]>(
    change: (source: string, ...args: A) => string | null | undefined,
    message: string | NoInfer<(source: string, ...args: A) => string>, invalid = '', stale = invalid,
  ) {
    return (...args: A) => {
      const block = view.value
      if (!block) return
      const next = change(block.code, ...args)
      if (next === undefined || !commit(block, next, next === null ? invalid : stale)) return
      if (message) success(typeof message === 'string' ? message : message(block.code, ...args))
      return next ?? undefined
    }
  }

  const annotate = action((source, id: string, note: NodeAnnotation) =>
    (map.isMindmapSource(source) ? map.updateMindmapNodeAnnotation : updateFlowchartNodeAnnotation)(source, id, note),
    '备注已保存，可撤销。', '无法定位节点，请重新打开备注。')
  const rename = action((source, id: string, text: string) =>
    (map.isMindmapSource(source) ? map.updateMindmapNodeLabel : flow.updateFlowchartNodeLabel)(source, id, text),
    '', '无法定位这个节点，请重新双击或在左侧源码中编辑。')

  function insertNode(shape: flow.FlowchartNodeShape, label: string, parent: string | null,
    relation: 'child' | 'sibling', tentative = false, branchLabel?: string) {
    const block = view.value
    if (!block || draft.value) return null
    const mindmap = map.isMindmapSource(block.code)
    const sibling = relation === 'sibling'
    const type = shape === 'diamond' ? 'hexagon' : shape
    const inserted = mindmap
      ? sibling ? map.insertMindmapSibling(block.code, parent, label, type) : map.insertMindmapNode(block.code, type, label, parent)
      : sibling && parent ? flow.insertFlowchartSiblingNode(block.code, shape, label, parent)
        : flow.insertFlowchartNode(block.code, shape, label, parent)
    if (!inserted) {
      toast('暂时无法在这里插入节点，请重新选择或在左侧源码中编辑。', 'error')
      return null
    }
    const id = 'nodeId' in inserted ? inserted.nodeId : 'node_' + inserted.nodeIndex
    const source = branchLabel && parent && !mindmap
      ? flow.labelNewBranch(inserted.source, { fromNodeId: parent, toNodeId: id }, branchLabel) : inserted.source
    if (!source) return null
    // A draft stays on the canvas. Confirming its label creates one undo step.
    if (tentative) draft.value = { id, parent, source }
    else {
      if (!commit(block, source, '源码已经变化，请重新选择节点。')) return null
      success('已插入' + (sibling ? '同级节点' : parent ? '子节点' : '独立节点') + '，可撤销。')
    }
    return id
  }

  return {
    ...navigation, insertNode,
    toggleBranch(id: string) {
      if (view.value) navigation.setView(map.toggleMindmapBranch(view.value.code, id))
    },
    annotateNode(id: string, note: NodeAnnotation) {
      try { annotate(id, note) }
      catch (error) { toast(error instanceof Error ? error.message : '备注保存失败。', 'error') }
    },
    editNodeLabel(id: string, text: string) {
      const pending = draft.value
      if ((pending && pending.id !== id) || rename(id, text) === undefined) return false
      success(pending ? '已插入节点，可撤销。' : '节点文字已更新，可撤销。')
      return true
    },
    editPreviewText(original: string, next: string | null) {
      const block = view.value
      return !!block && block.code === original && !draft.value &&
        commit(block, next, '无法应用此文字，请检查字段格式或特殊字符。')
    },
    async applyFlowEdit(original: string, next: string | null, message?: string) {
      const block = view.value
      const revision = version.value
      if (!block || block.code !== original || draft.value || next === original || next === null) return false
      try { await validate(next) }
      catch {
        toast('修改后的图表无法渲染，已保留原稿。', 'error')
        return false
      }
      if (revision !== version.value || draft.value || !commit(block, next, '图表已变化，请重新选择。')) return false
      if (message) success(message)
      return true
    },
    insertStep(edge: flow.FlowchartEdge, label: string, shape: flow.FlowchartNodeShape) {
      const block = view.value
      if (!block) return null
      const step = flow.insertFlowchartStep(block.code, edge, label, shape)
      if (!step || !commit(block, step.source, '')) {
        toast('无法安全拆分这条连线，请在源码中编辑。', 'error')
        navigation.locateEdge(edge)
        return null
      }
      success('已插入步骤，原连线条件保留在前半段。可撤销。')
      return step.nodeId
    },
    deleteNodes(ids: string[]) {
      const block = view.value
      if (!block || !ids.length) return
      const mindmap = map.isMindmapSource(block.code)
      const next = (mindmap ? map.deleteMindmapNodes : flow.deleteFlowchartNodes)(block.code, ids)
      const error = mindmap && ids.includes('node_0') ? '脑图根节点不能删除，请取消选择根节点后重试。'
        : '暂时无法安全删除，请重新选择节点或在左侧源码中编辑。'
      if (commit(block, next, error)) success('已删除选中的节点及相关' + (mindmap ? '子树' : '连线') + '，可用一次撤销恢复。')
    },
    styleNodes: action((source, ids: string[], change: NodeStyleChange) => {
      const next = updateNodeAppearance(source, ids, change)
      return next === source ? undefined : next
    }, (_, _ids, change) => (change === 'resetColors' ? '已恢复原色' : change ? '节点外观已更新' : '已移除节点自定义外观') + '，可撤销。',
    '无法修改这些节点，请重新选择后再试。'),
    editEdgeLabel: action(flow.updateFlowchartEdgeLabel, '连接线文字已更新，可撤销。', '无法安全修改这条连线，请重新打开编辑。'),
    deleteEdge: action(flow.deleteFlowchartEdge, '连线已删除，可在左侧撤销。', '暂时无法安全删除这条连线，请在左侧源码中编辑。',
      '源码已经变化，请重新打开连线菜单后再试。'),
    moveNode: action((source, id: string, parent: string) => map.isMindmapSource(source) ? map.moveMindmapNode(source, id, parent) : undefined,
      '节点及其子树已移动，可在左侧撤销。', '暂时无法移动这个节点，请重新选择目标父节点。', '源码已经变化，请重新打开节点菜单后再试。'),
    shiftNode: action(map.shiftMindmapNode, '', '', '源码已经变化，请重新选择节点后再试。'),
    reorderNode: action((source, id: string, target: string) =>
      (map.isMindmapSource(source) ? map.reorderMindmapNode : flow.reorderFlowchartNode)(source, id, target),
      '节点顺序已调整，可用撤回恢复。', '暂时无法安全调整这个节点，请通过左侧源码排序。', '源码已经变化，请重新拖拽排序。'),
    connectNodes: action(flow.insertFlowchartEdge, (source, from, to) => {
      const name = (id: string) => flow.getFlowchartNodeLabel(source, id) || id
      return '已连接「' + name(from) + '」→「' + name(to) + '」'
    }, '无法建立连线，请检查节点是否有效，不能自连接或重复连线。允许已有路径和回路。', '源码已经变化，请重新拖拽连线。'),
  }
}
