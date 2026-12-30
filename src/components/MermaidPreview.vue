<script setup lang="ts">
import type { SubflowStop } from '../composables/useSubflows'
import { useNodeLinks } from '../composables/useNodeLinks'
import type { DocumentLink } from '../utils/documentLinks'
import { lazyDialog, useLazyDialog } from '../composables/useLazyDialog'
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, shallowRef, watch } from 'vue'
import {
  SlidersHorizontal, AlertTriangle, CirclePlay, Link2, ArrowUpRight,
  ArrowUpLeft, ArrowDownUp, ArrowUp, ArrowDown, ChevronRight, Palette, Pencil, StickyNote,
  ChevronDown, CodeXml, Network, GitFork, Scan, RectangleHorizontal, SquareRoundCorner, Circle,
  FileArchive, FileOutput,
  FileDown,
  Image as ImageIcon,
  Info,
  LoaderCircle,
  ListChecks,
  ListPlus,
  Maximize2,
  Minimize2,
  MoveRight,
  Search,
  Sparkles,
  Trash2,
  Waypoints,
} from '@lucide/vue'
import {
  isDarkMermaidTheme,
  mermaidThemePresets,
  themeGroupLabels,
} from '../data/themePresets'
import { useCanvasNotice } from '../composables/useCanvasNotice'
import type { RenderedMermaidDiagram } from '../composables/useMermaidRenderer'
import type {
  ExportBackground,
  MermaidTheme,
  PngPadding,
  PngScale,
} from '../types/diagram'
import { previewTextEdit, type TextEdit } from '../utils/previewText'
import { branchPaths, decisionTools, reviewFlow, type BranchPath, type FlowIssue } from '../utils/flowReview'
import { previewSourceLine } from '../utils/previewSource'
import { edgeAtPointer, findEditableEdge, getEditableEdge, prepareEditableEdges } from '../utils/previewEdges'
import type { DiagramLayout } from '../utils/applyDiagramLayout'
import {
  flowchartStructure, indexFlowchartNodes,
  canInsertFlowchartStep, edgePaintState, updateEdgePaint, edgeOperator, edgeOperators, updateEdgeOperator, routeStyles,
  insertFlowchartEdge, insertFlowchartNode, labelNewBranch,
  insertDecisionPair, flowchartLabelRanges, flowchartShapeRange, updateFlowchartNodeShape,
  getFlowchartEdgeLabel, getFlowchartNodeIdFromDomId,
  isEditableFlowchartNodeId,
  isFlowchartSource,
  type FlowchartEdge,
  type FlowchartNodeShape,
} from '../utils/editFlowchartNode'
import {
  getMindmapNodeIdFromDomId,
  getMindmapNodeIndexFromDomId,
  canMoveMindmapNode,
  mindmapSibling,
  findMindmapNodeRanges,
  getMindmapFoldedCounts,
  readMindmapNodeAnnotation,
  isMindmapSource,
} from '../utils/editMindmapNode'
import { PRESET_PREVIEW_ZOOMS, usePreviewViewport } from '../composables/usePreviewViewport'
import type { NodeSizing } from '../utils/diagramAppearance'
import StudioSelect, { type StudioOption } from './StudioSelect.vue'
import { hasStableMindmapOrder, revealMindmapNode } from '../utils/mindmapView'
import ExportNameField from './ExportNameField.vue'
import { downloadBase } from '../utils/exportNames'
import PngExportPreview from './PngExportPreview.vue'
import CanvasMap from './CanvasMap.vue'
import EdgeLabelDialog from './EdgeLabelDialog.vue'
import DiagramMenuItem from './DiagramMenuItem.vue'
import { readFlowchartNodeAnnotation, type NodeAnnotation } from '../utils/nodeAnnotation'
import { isComposingKey, resolveHistoryNode, type HistoryNodeAnchor } from '../utils/editorInteraction'
import type { NodeStyle, NodeStyleChange } from '../utils/nodeAppearance'
import { sharedNodeAppearance } from '../utils/nodeColors'
import { calculateCanvasSize } from '../utils/exportDiagram'

interface PreviewDragState {
  pointerId: number
  startClientX: number
  startClientY: number
  startScrollLeft: number
  startScrollTop: number
}

type DragMode = 'edge' | 'sort'
interface NodeDragState {
  mode: DragMode
  pointerId: number
  sourceNodeId: string
  sourceNode: SVGGElement
  startClientX: number
  startClientY: number
  clientX: number
  clientY: number
  active: boolean
  targetNode: SVGGElement | null
}

type NodeEditorState =
  | { mode: 'view'; nodeId: string; label: string }
  | { mode: 'delete'; nodeIds: string[]; label: string; suffix: string }
  | { mode: 'insert'; edge?: FlowchartEdge; afterNodeId: string | null; shape: FlowchartNodeShape;
      label: string; relation: 'child' | 'sibling' }
  | MindmapMoveState

interface MindmapMoveState {
  mode: 'move'
  nodeId: string
  nodeIndex: number
  targetIndex: number | null
}

interface DiagramContextMenu {
  invoker: HTMLElement | SVGElement | null
  nodeId: string | null
  edge: FlowchartEdge | null
  nodeIds: string[]
}

interface InlineNodeEditorState {
  text?: TextEdit
  error?: string
  nodeId: string
  label: string
  left: number
  top: number
  width: number
  height: number
}

const nodeShapeOptions: Array<{ value: FlowchartNodeShape; label: string }> = [
  { value: 'rectangle', label: '矩形节点' },
  { value: 'rounded', label: '圆角节点' },
  { value: 'diamond', label: '判断节点' },
  { value: 'circle', label: '圆形节点' },
]

const mindmapShapeOptions = nodeShapeOptions.filter(({ value }) => value !== 'diamond').map(item => ({
  ...item, icon: item.value === 'circle' ? Circle : item.value === 'rounded' ? SquareRoundCorner : RectangleHorizontal,
}))

const props = defineProps<{
  canvasOnly?: boolean
  aiReady: boolean
  suggestBlankTitle: (step: string) => string | undefined
  preview: RenderedMermaidDiagram | null
  activeDiagramCode: string
  fullCode: string | null
  localView: boolean
  imagePayload: (title?: string) => string
  exportImage: RenderedMermaidDiagram | null
  exportError: string
  diagramTitle: string
  downloadTitle: string
  deliveryTitle: string
  activeDiagramIndex: number
  styleNodes: (nodeIds: string[], change: NodeStyleChange) => string | undefined
  editPreviewText: (original: string, next: string | null) => boolean
  applyFlowEdit: (original: string, next: string | null, message?: string) => Promise<boolean>
  editNodeLabel: (nodeId: string, label: string) => boolean
  insertStep: (edge: FlowchartEdge, label: string) => string | null
  insertNode: (shape: FlowchartNodeShape, label: string, anchor: string | null, relation: 'child' | 'sibling', tentative: boolean, branchLabel?: string) => string | null
  draftNode?: { id: string; parent: string | null }
  errorMessage: string
  issueHint?: string
  isRendering: boolean
  isExporting: boolean
  exportingType: 'svg' | 'zip' | ''
  backgroundColor: string
  diagramCount: number
  batchProgress: { current: number; total: number }
}>()

const exportScope = defineModel<'full' | 'visible'>('exportScope', { required: true })
const theme = defineModel<MermaidTheme>('theme', { required: true })
const layout = defineModel<DiagramLayout>('layout', { required: true })
const nodeSizing = defineModel<NodeSizing>('nodeSizing', { required: true })
const background = defineModel<ExportBackground>('background', { required: true })
const pngScale = defineModel<PngScale>('pngScale', { required: true })
const pngPadding = defineModel<PngPadding>('pngPadding', { required: true })

const emit = defineEmits<{
  openLink: [link: DocumentLink, first?: boolean]
  linked: [message: string]
  locateSource: []
  startDiagram: [source: string, nameFrom?: string, canvas?: boolean]
  assistant: []
  exportSvg: [name: string, editable?: boolean]
  exportZip: []
  prepareZip: [delay?: number]
  annotateNode: [nodeId: string, annotation: NodeAnnotation]
  deleteNodes: [nodeIds: string[]]
  cancelInsert: []
  previewLine: [line: number, keepFocus: boolean]
  locateEdge: [edge: FlowchartEdge]
  editEdgeLabel: [edge: FlowchartEdge, label: string]
  deleteEdge: [fromNodeId: string, toNodeId: string, occurrence: number]
  connectNodes: [fromNodeId: string, toNodeId: string, asReturn?: boolean]
  reorderNode: [nodeId: string, targetNodeId: string]
  shiftNode: [nodeId: string, direction: -1 | 1]
  toggleBranch: [nodeId: string]
  setView: [source: string | null]
  shareView: []
  moveNode: [nodeId: string, newParentNodeId: string]
}>()

const { dialog: finishPanel, mounted: reviewing, show: showReview, closed: reviewClosed } = useLazyDialog(() => { paths.value = [] })
const BlankCanvas = defineAsyncComponent(() => import('./BlankCanvas.vue'))
const FlowPaths = defineAsyncComponent(() => import('./FlowPaths.vue'))
const LinkTargets = defineAsyncComponent(() => import('./LinkTargets.vue'))
const DiagramAppearancePanel = defineAsyncComponent(() => import('./DiagramAppearancePanel.vue'))
const MindmapOutline = defineAsyncComponent(() => import('./MindmapOutline.vue'))
const BranchDialog = lazyDialog(() => import('./BranchDialog.vue'))
const NodeColorBar = defineAsyncComponent(() => import('./NodeColorBar.vue'))
const NodeQuickBar = defineAsyncComponent(() => import('./NodeQuickBar.vue'))
const NodeAppearanceDialog = lazyDialog(() => import('./NodeAppearanceDialog.vue'))
const NodeAnnotationDialog = lazyDialog(() => import('./NodeAnnotationDialog.vue'))
const DocumentLinkDialog = lazyDialog(() => import('./DocumentLinkDialog.vue'))
const DeliveryDialog = lazyDialog(() => import('./DeliveryDialog.vue'))
const delivering = ref(false)
const AiSelection = lazyDialog(() => import('./AiSelection.vue'))
const selectionTask = shallowRef<string[]>()
function editSelection() {
  const ids = contextMenu.value?.nodeIds
  if (!ids?.length || !isDiagramInteractionCurrent() || props.draftNode) return
  closeContextMenu()
  selectionTask.value = ids
}
watch([() => props.activeDiagramCode, () => props.activeDiagramIndex], () => { selectionTask.value = undefined })

const FlowRun = lazyDialog(() => import('./FlowRun.vue'))
const running = ref(false)
watch(() => props.preview, () => { running.value = false })
function startRun() {
  if (!isDiagramInteractionCurrent() || props.draftNode) return
  finishPanel.value?.close()
  releasePreviewInteractions()
  running.value = true
}
const pngPanel = ref<InstanceType<typeof PngExportPreview>>()
const checks = ref<FlowIssue[]>([])
const paths = shallowRef<BranchPath[]>([])
const checkedEdges = ref(0)
function finishDrawing() {
  const diagram = diagramElement.value
  if (!diagram || !isDiagramInteractionCurrent()) return
  checkedEdges.value = diagram.querySelectorAll('path.flowchart-link[id], g.edge.flowchart-link[data-id] > path:not(.marker):not(.edge-step-highlight):not(.edge-hit-area)').length
  const graph = flowchartStructure(props.activeDiagramCode)
  checks.value = reviewFlow(graph, new Set(editableNodes.value.keys()), checkedEdges.value)
  paths.value = checks.value.length ? [] : branchPaths(graph)
  void showReview(isDiagramInteractionCurrent)
}
function visitIssue(item: Omit<FlowIssue, 'message'>) {
  finishPanel.value?.close()
  if (!item.id || !isDiagramInteractionCurrent()) return
  dragMode.value = null
  linking.value = undefined
  if (item.condition && diagramElement.value) {
    const target = findEditableEdge(diagramElement.value, item.condition.edge)
    if (target && getFlowchartEdgeLabel(props.activeDiagramCode, target.edge)?.trim() === item.condition.label) {
      target.anchor.scrollIntoView({ block: 'center', inline: 'center' })
      openEdgeLabelEditor(target)
      return
    }
  }
  locateNode(item.id)
  if (item.connect) void nextTick(() => beginLink(item.id))
}
const edgeLabelDialog = ref<InstanceType<typeof EdgeLabelDialog> | null>(null)
const {
  locked, lockPadding, toggleViewLock, previewStage, diagramElement, previewZoom, isCustomPreviewZoom, previewZoomPercent,
  getPaintedDiagramRect, diagramStyle, updatePreviewZoom, resetPreviewPosition, rememberPreviewPosition,
  snapshotViewport, restoreViewport, restorePreviewPosition, handlePreviewWheel, cancelPendingZoomAnchor, alignAfterInsert, clearOffset,
} = usePreviewViewport(props, syncInlineNodeEditorPosition)
const previewPanel = ref<HTMLElement | null>(null)
const fullscreenButton = ref<HTMLButtonElement | null>(null)
const note = shallowRef<{ id: string; label: string; value: NodeAnnotation | null; original: string }>()
const appearance = shallowRef<{ ids: string[]; label: string; initial: NodeStyle; original: string }>()
const nodeEditorDialog = ref<HTMLDialogElement | null>(null)
const insertShortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ Enter' : 'Ctrl + Enter'
const nodeEditorInput = ref<HTMLTextAreaElement | null>(null)
const editingNode = ref<NodeEditorState | null>(null)
const inlineNodeEditorInput = ref<HTMLTextAreaElement | null>(null)
const inlineEditingNode = ref<InlineNodeEditorState | null>(null)
const keyHint = ref<HTMLElement>()
useCanvasNotice(keyHint, () => props.preview, 'keys')
const contextMenuElement = ref<HTMLElement | null>(null)
const contextMenu = shallowRef<DiagramContextMenu | null>(null)
const menuPopover = Object.hasOwn(HTMLElement.prototype, 'popover')
const nativeFocusGroup = 'focusGroup' in HTMLElement.prototype
// Let the browser treat the toolbar button as part of the popover's light-dismiss region.
const menuCommand = !menuPopover ? {} : 'commandForElement' in HTMLButtonElement.prototype
  ? { commandfor: 'diagram-menu', command: 'toggle-popover' } : { popovertarget: 'diagram-menu' }
const selectedMenuOpen = computed(() => contextMenu.value?.invoker instanceof HTMLButtonElement)
function nodeCaption(id: string | null) {
  if (!id) return '当前节点'
  const label = editableNodes.value.get(id)?.label.trim().replace(/\s+/g, ' ') || id
  return label.length > 30 ? label.slice(0, 30) + '…' : label
}

const menuTitle = computed(() => {
  const menu = contextMenu.value
  if (!menu) return ''
  if (menu.edge) return '连线操作'
  if (menu.nodeIds.length > 1) return '批量节点操作'
  if (menu.nodeId) return isMindmapDiagram.value ? '脑图节点操作' : '节点操作'
  return isMindmapDiagram.value ? '脑图操作' : '画布操作'
})
const selectedNodeIds = shallowReactive(new Set<string>())
const nodeAction = computed(() => isFlowchart.value && !selectedNodeIds.size ? '插入节点' : '节点操作')
const nodeDrag = ref<NodeDragState | null>(null)
const dragMode = ref<DragMode | null>(null)
const connectionMode = computed(() => dragMode.value === 'edge')
const sortMode = computed(() => dragMode.value === 'sort')
const isDraggingPreview = ref(false)
const nativeFullscreenActive = ref(false)
const fallbackFullscreenActive = ref(false)
const fullscreenBusy = ref(false)
const fullscreenHeaderHidden = ref(false)
const isFullscreen = computed(
  () => nativeFullscreenActive.value || fallbackFullscreenActive.value,
)
const canDeleteSelectedNodes = computed(() => {
  const ids = contextMenu.value?.nodeIds ?? []
  return ids.length > 1 && !(isMindmapDiagram.value && ids.includes('node_0'))
})
let fullscreenHeaderTimer: number | undefined
let previewDragState: PreviewDragState | null = null
let suppressNextDragClick = false
let preparedDiagramCode = ''
let historyNodeAnchor: Array<HistoryNodeAnchor & { before: DOMRect; tree?: ReturnType<typeof findMindmapNodeRanges> }> | undefined
// On creation the parent is a fallback if rendering changes the requested
// ID. A standalone insertion has no parent and still needs to be revealed.
let pendingNode: { id: string; insertion?: { parent: string | null; before?: DOMRect; edit?: boolean; children?: string[] } } | undefined
const themeOptions = mermaidThemePresets.map(preset => ({
  value: preset.id, label: preset.name, group: themeGroupLabels[preset.group], hint: preset.description,
  colors: preset.palette, sample: preset.backgroundColor,
}))
const backgroundOptions: StudioOption<ExportBackground>[] = [
  { value: 'theme', label: '跟随主题', icon: Palette },
  { value: 'white', label: '纯白色', sample: '#ffffff' },
  { value: 'transparent', label: '透明', sample: 'transparent' },
]
const zoomOptions = computed<StudioOption<number | 'fit' | 'lock'>[]>(() => [
  { value: 'fit', label: '适应窗口', icon: Scan },
  ...(isCustomPreviewZoom.value ? [{ value: previewZoom.value, label: '当前 ' + previewZoomPercent.value + '%' }] : []),
  ...PRESET_PREVIEW_ZOOMS.map(value => ({ value, label: value * 100 + '%' })),
  ...(isFlowchart.value ? [{ value: 'lock' as const, label: locked.value ? '解除锁定' : '锁定视图' }] : []),
])

const DirectionPreview = lazyDialog(() => import('./DirectionPreview.vue'))
const comparing = ref(false)
const appearancePanelOpen = ref(false)
const colorBarOpen = ref(false)
const colorButton = ref<HTMLButtonElement>()
let styledSource: string | undefined
const outlineOpen = ref(false)
const nodeSearch = ref('')
interface EditableNode { id: string; label: string; offset: number; element: SVGGElement }
const editableNodes = shallowRef(new Map<string, EditableNode>())
const { links: nodeLinks, destination, editingLink } = useNodeLinks(props,editableNodes,openLink)
function manageLink(id?: string | null) {
  if (!id || !isDiagramInteractionCurrent() || props.draftNode) return
  closeContextMenu()
  editingLink.value = id
}
function openLink(id: string) {
  if (!isDiagramInteractionCurrent() || props.draftNode) return
  const link = nodeLinks.value.get(id)
  if (!link || !destination(id)) return manageLink(id)
  closeContextMenu()
  emit('openLink',link)
}
function linked(message: string) {
  const id = editingLink.value
  editingLink.value = ''
  emit('linked',message)
  if (id) setNodeSelection(id)
}
const searchableNodes = computed(() => Array.from(editableNodes.value.values()))
const selectedIds = computed(() => [...selectedNodeIds])
const selectedAppearance = computed(() => sharedNodeAppearance(selectedIds.value.flatMap(id => {
  const node = editableNodes.value.get(id)
  return node ? [node.element] : []
})))
const searchIndex = ref(-1)
const searchMatches = computed(() => {
  const query = nodeSearch.value.trim().toLocaleLowerCase()
  if (!query) return []
  const all = isMindmapDiagram.value && props.fullCode ? fullNodes.value : searchableNodes.value
  return all.filter(node => node.label.toLocaleLowerCase().includes(query))
})
let revealId: string | undefined
const beforeSearch = ref<string>()
watch([nodeSearch, () => props.fullCode], () => { searchIndex.value = -1; revealId = undefined })
watch([() => props.fullCode, () => props.activeDiagramIndex], () => { beforeSearch.value = undefined })
function restoreFolds() {
  if (beforeSearch.value && !props.isRendering) {
    emit('setView', beforeSearch.value)
    beforeSearch.value = undefined
    nodeSearch.value = ''
  }
}
function prepareHistoryNavigation() {
  const nodeId = selectedNodeIds.values().next().value ?? getEditableNode(document.activeElement)?.dataset.id
  const mindmap = isMindmapDiagram.value
  const index = nodeId && mindmap ? getMindmapNodeIndexFromDomId(nodeId) : null
  const parent = index === null ? null : mindmapNodeOptions.value[index]?.parentIndex
  // Undoing a new branch removes the focused leaf. Keep its parent in reach
  // instead of focusing the next branch that inherited its numeric ID.
  historyNodeAnchor = []
  const tree = mindmap ? mindmapNodeOptions.value : undefined
  for (const id of [nodeId, parent == null ? null : 'node_' + parent]) {
    const node = id && editableNodes.value.get(id)
    if (node) historyNodeAnchor.push({ id: node.id, label: node.label, mindmap, tree, before: node.element.getBoundingClientRect() })
  }
  rememberPreviewPosition()
}
function cancelPendingFocus() {
  // Moving away before the first paint must also discard the provisional graph.
  if (pendingNode?.insertion?.edit) emit('cancelInsert')
  historyNodeAnchor = undefined
  pendingNode = undefined
}
defineExpose({ snapshotViewport, restoreVisit, setPendingNodeFocus, toggleFullscreen, prepareHistoryNavigation, cancelPendingFocus, saveInlineNodeLabel, isFullscreen })

function handleSearchKeydown(event: KeyboardEvent) {
  if (isComposingKey(event)) return
  if (event.key === 'Enter') { event.preventDefault(); locateSearchResult(event.shiftKey ? -1 : 1) }
  if (event.key === 'Escape') nodeSearch.value = ''
}
function handleNodeDialogShortcut(event: KeyboardEvent) {
  if (isComposingKey(event)) return
  const step = editingNode.value?.mode === 'insert' && editingNode.value.edge
  if ((event.metaKey || event.ctrlKey || (step && !event.shiftKey)) && event.key === 'Enter') { event.preventDefault(); submitNodeDialog() }
}

function locateNode(id: string) {
  if (!isDiagramInteractionCurrent()) return
  const node = findEditableNodeById(id)
  if (!node) return
  setNodeSelection(id)
  node.scrollIntoView({ block: 'center', inline: 'center', behavior: 'auto' })
  rememberPreviewPosition()
}
function zoomFromMenu(value: number | 'fit' | 'lock') {
  if (value === 'lock') return void toggleViewLock()
  const matches = searchMatches.value
  const match = matches[searchIndex.value < 0 && matches.length === 1 ? 0 : searchIndex.value]
  let target: Element | undefined
  if (value !== 'fit' && match && isDiagramInteractionCurrent()) {
    if ('id' in match) target = findEditableNodeById(match.id)
    else {
      // A visible mindmap node may have a different id after a fold.
      const found = revealMindmapNode(props.activeDiagramCode, match.index)
      if (found?.source === props.activeDiagramCode) target = findEditableNodeById(found.id)
    }
  }
  if (value === 'fit') keepEditingScale.value = false
  updatePreviewZoom(value, target)
}
function toggleOutlineBranch(id: string) {
  if (isDiagramInteractionCurrent()) emit('toggleBranch', id)
}

function locateSearchResult(direction: number) {
  if (!searchMatches.value.length || !isDiagramInteractionCurrent()) return
  searchIndex.value = searchIndex.value < 0
    ? direction > 0 ? 0 : searchMatches.value.length - 1
    : (searchIndex.value + direction + searchMatches.value.length) % searchMatches.value.length
  const match = searchMatches.value[searchIndex.value]
  if ('id' in match) return locateNode(match.id)
  if (!foldedBranches.value.size) return locateNode('node_' + match.index)
  const found = revealMindmapNode(props.activeDiagramCode, match.index)
  if (!found) return
  if (found.source === props.activeDiagramCode) return locateNode(found.id)
  beforeSearch.value ??= props.activeDiagramCode
  revealId = found.id
  emit('setView', found.source)
}

const showDarkBackgroundWarning = computed(
  () => isDarkMermaidTheme(theme.value) && background.value !== 'theme',
)
const isMindmapDiagram = computed(() => isMindmapSource(props.activeDiagramCode))
const isFlowchart = computed(() => isFlowchartSource(props.activeDiagramCode))
const supportsNodes = computed(() => isFlowchart.value || isMindmapDiagram.value)
const layoutChoices = computed<StudioOption<DiagramLayout>[]>(() => {
  const source = { value: 'source' as const, label: '跟随代码', icon: CodeXml }
  return isMindmapDiagram.value
    ? [source, { value: 'radial', label: '放射状', icon: Network }, { value: 'tree', label: '树状', icon: GitFork }]
    : [source, { value: 'horizontal', label: '横版', icon: MoveRight }, { value: 'vertical', label: '竖版', icon: ArrowDown }]
})
const displayedLayout = computed({
  get: () => layoutChoices.value.some(choice => choice.value === layout.value) ? layout.value : 'source',
  set: (next: DiagramLayout) => { layout.value = next },
})
const mindmapNodeOptions = computed(() => {
  if (!isMindmapDiagram.value) return []
  return findMindmapNodeRanges(props.activeDiagramCode)
})
const fullNodes = computed(() => props.fullCode && props.fullCode !== props.activeDiagramCode
  ? findMindmapNodeRanges(props.fullCode) : mindmapNodeOptions.value)
const exportOptions = computed(() => [
  { value: 'full' as const, label: '完整脑图 ' + fullNodes.value.length + ' 个节点' },
  { value: 'visible' as const, label: '当前视图 ' + mindmapNodeOptions.value.length + ' 个节点' },
])
const contextIndex = computed(() => getMindmapNodeIndexFromDomId(contextMenu.value?.nodeId ?? '') ?? -1)
const moveTargetOptions = computed(() => {
  const nodes = mindmapNodeOptions.value
  const target = nodes[editingNode.value?.mode === 'move' ? editingNode.value.nodeIndex : contextIndex.value]
  return target ? nodes.filter(candidate => canMoveMindmapNode(target, candidate.index)) : []
})
const parentOptions = computed(() => moveTargetOptions.value.map(option => ({
  value: option.index, label: option.label.replace(/\s+/g, ' '), depth: option.depth,
})))
const canMoveContextMindmapNode = computed(() => moveTargetOptions.value.length > 0)

const svgMarkup = computed(() => props.preview?.svg ?? '')
const previewReady = computed(() => Boolean(props.preview) && !props.errorMessage && !props.isRendering)
const visit = shallowRef<{ stop?: SubflowStop; first: boolean }>()
function restoreVisit(stop?: SubflowStop, first = false) {
  visit.value = { stop, first }
}
watch([visit,previewReady,editableNodes], async ([request]) => {
  if (!request || !isDiagramInteractionCurrent()) return
  visit.value = undefined
  const { stop } = request
  const ready = editableNodes.value
  await restoreViewport(stop?.position)
  if (ready !== editableNodes.value) return
  const id = request.first ? ready.keys().next().value : stop && [...nodeLinks.value].find(([,link]) => link.id === stop.link)?.[0]
  const node = id && findEditableNodeById(id)
  if (!node) return
  setNodeSelection(id)
  node.focus({ preventScroll:true })
  const stage = previewStage.value?.getBoundingClientRect(), box = node.getBoundingClientRect()
  if (stage && (box.bottom < stage.top || box.top > stage.bottom || box.right < stage.left || box.left > stage.right)) locateNode(id)
}, { flush:'post' })
const canExport = computed(() => !props.draftNode && previewReady.value && !!props.exportImage && !props.isExporting)
watch(canExport, enabled => { if (!enabled) delivering.value = false })
const canExportAll = computed(() => !props.draftNode && props.diagramCount > 1 && !props.isExporting)

const filename = ref(props.downloadTitle)
const { dialog: nameDialog, mounted: naming, show: showName, closed: nameClosed } = useLazyDialog()
const svgName = ref('')
const includeSource = ref(false)
const embedDisabled = computed(() => !props.fullCode || (exportScope.value === 'visible' && props.fullCode !== props.activeDiagramCode))
watch([() => props.downloadTitle, () => props.activeDiagramIndex], () => {
  nameDialog.value?.close()
  filename.value = props.downloadTitle
})
async function editDownloadName() {
  includeSource.value = false
  svgName.value = filename.value
  await showName()
  nameDialog.value?.querySelector('input')?.select()
}
function exportNamedSvg() {
  if (!canExport.value) return
  filename.value = downloadBase(svgName.value, props.downloadTitle)
  nameDialog.value?.close()
  emit('exportSvg', filename.value, includeSource.value)
}

const baseSizeLabel = computed(() => {
  if (!props.preview) return '等待预览'
  return `${Math.ceil(props.preview.dimensions.width)} × ${Math.ceil(props.preview.dimensions.height)}`
})

const pngSizeError = computed(() => {
  if (!props.exportImage) return ''
  try { calculateCanvasSize(props.exportImage.dimensions, pngScale.value, pngPadding.value); return '' }
  catch (error) { return error instanceof Error ? error.message : '导出尺寸超出限制。' }
})

const outputSizeLabel = computed(() => {
  if (!props.exportImage) return ''
  const width = Math.ceil((props.exportImage.dimensions.width + pngPadding.value * 2) * pngScale.value)
  const height = Math.ceil((props.exportImage.dimensions.height + pngPadding.value * 2) * pngScale.value)
  return `${width} × ${height} px`
})

const linking = shallowRef<{ id: string; point?: { x: number; y: number } }>()
function beginLink(id: string) {
  if (!findEditableNodeById(id) || !isDiagramInteractionCurrent()) return
  hideEdgeTools()
  stopFullscreenHeaderTimer()
  linking.value = { id }
}
function endLink(to?: string, asReturn = false) {
  const from = linking.value?.id
  linking.value = undefined
  if (!from || !isDiagramInteractionCurrent()) return
  findEditableNodeById(from)?.focus({ preventScroll: true })
  if (to && to !== from && findEditableNodeById(to)) emit('connectNodes', from, to, asReturn)
  startFullscreenHeaderTimer()
}
watch([svgMarkup, dragMode, contextMenu, () => props.activeDiagramCode, () => props.activeDiagramIndex], () => { linking.value = undefined })
const edgeDragLine = computed(() => {
  const link = linking.value
  if (link?.point && !isDraggingPreview.value) {
    const box = findEditableNodeById(link.id)?.getBoundingClientRect()
    if (box) return { x1: box.left + box.width/2, y1: box.top + box.height/2, x2: link.point.x, y2: link.point.y }
  }
  const drag = nodeDrag.value
  if (!drag?.active || drag.mode !== 'edge') return null

  const sourceRect = drag.sourceNode.getBoundingClientRect()
  const targetRect = drag.targetNode?.getBoundingClientRect()
  return {
    x1: sourceRect.left + sourceRect.width / 2,
    y1: sourceRect.top + sourceRect.height / 2,
    x2: targetRect ? targetRect.left + targetRect.width / 2 : drag.clientX,
    y2: targetRect ? targetRect.top + targetRect.height / 2 : drag.clientY,
  }
})

const inlineNodeEditorStyle = computed(() => {
  const editor = inlineEditingNode.value
  if (!editor) return undefined
  return {
    left: `${editor.left}px`,
    top: `${editor.top}px`,
    width: `${editor.width}px`,
    height: `${editor.height}px`,
  }
})

function findEditableNodeById(id: string) {
  return editableNodes.value.get(id)?.element
}

function getInlineNodeEditorPosition(nodeId: string, text?: TextEdit, label = text?.label ?? '') {
  const node = text?.anchor ?? findEditableNodeById(nodeId)
  const stage = previewStage.value
  const paper = diagramElement.value?.parentElement
  if (!node || !stage || !paper) return null

  const rect = node.getBoundingClientRect()
  const bounds = paper.getBoundingClientRect()
  const lines = label.split('\n')
  // Budget one em per character for CJK text, independently of canvas zoom.
  const longest = lines.reduce((n, line) => Math.max(n, line.length), 0)
  const width = Math.min(stage.clientWidth - 16, Math.max(208, rect.width, Math.min(420, longest * 15 + 40)))
  const columns = Math.max(1, Math.floor((width - 40) / 15))
  const rows = lines.reduce((n, line) => n + Math.max(1, Math.ceil(line.length / columns)), 0)
  const height = Math.max(48, Math.min(stage.clientHeight - 96, 200, rows * 22 + 26))
  const x = rect.left + rect.width / 2
  const y = rect.top + rect.height / 2
  // A zoomed canvas can extend beyond the visible stage on either side.
  const view = stage.getBoundingClientRect()
  const place = (center: number, size: number, start: number, span: number) =>
    Math.max(start + 4, Math.min(center - size / 2, start + span - size - 4))
  return {
    left: place(x, width, view.left, stage.clientWidth) - bounds.left,
    top: place(y, height, view.top, stage.clientHeight) - bounds.top,
    width,
    height,
  }
}

watch(() => inlineEditingNode.value?.label, syncInlineNodeEditorPosition)

function syncInlineNodeEditorPosition() {
  const editor = inlineEditingNode.value
  if (!editor) return
  const position = getInlineNodeEditorPosition(editor.nodeId, editor.text, editor.label)
  if (!position) return
  inlineEditingNode.value = { ...editor, ...position }
}

function schedulePendingNodeFocusRestore() {
  const request = pendingNode
  if (!request) return
  void nextTick(() => window.requestAnimationFrame(() => {
    if (request !== pendingNode || inlineEditingNode.value || !isDiagramInteractionCurrent()) return
    pendingNode = undefined
    // A click or keyboard action may already have moved focus out of the canvas.
    const focused = document.activeElement
    if (focused && focused !== document.body && !previewPanel.value?.contains(focused)) return
    const fallback = request.insertion?.parent
    const node = findEditableNodeById(request.id) ?? (fallback && findEditableNodeById(fallback))
    if (!node) return previewStage.value?.focus({ preventScroll: true })
    if (!selectedNodeIds.size) setNodeSelection(node.dataset.id!)
    node.focus({ preventScroll: true })
    if (request.insertion && !fallback) node.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }))
}

function startDiagram(source: string, id: string, nameFrom?: string, canvas?: boolean) {
  if (props.activeDiagramCode || props.isExporting) return
  setPendingNodeFocus(id)
  emit('startDiagram', source, nameFrom, canvas)
}

function setPendingNodeFocus(id: string) {
  pendingNode = { id }
}

function clearLinkPointer() {
  if (linking.value?.point) linking.value = { id: linking.value.id }
}

function handlePreviewScroll() {
  clearLinkPointer()
  rememberPreviewPosition()
  syncInlineNodeEditorPosition()
  closeContextMenu()
}

function handlePreviewPointerDown(event: PointerEvent) {
  const stage = previewStage.value
  const target = event.target
  const node = getEditableNode(target)
  const isInteractiveTarget = target instanceof Element && target.closest('a, button, input, select, textarea')
  if (
    dragMode.value &&
    stage &&
    props.preview &&
    isDiagramInteractionCurrent() &&
    event.pointerType === 'mouse' &&
    event.button === 0 &&
    event.isPrimary &&
    node &&
    !isInteractiveTarget
  ) {
    startNodeDrag(event, node, dragMode.value)
    return
  }

  // SVG <g> elements are not consistently focused by a mouse click in every
  // browser. Focus the editable node explicitly so the next Tab/Enter key is
  // handled by the mindmap keyboard actions instead of leaving the page.
  if (
    node &&
    !connectionMode.value &&
    !sortMode.value &&
    event.isPrimary &&
    event.button === 0 &&
    !isInteractiveTarget
  ) {
    window.getSelection()?.removeAllRanges()
    node.focus({ preventScroll: true })
    return
  }

  if (
    !stage ||
    !props.preview ||
    event.pointerType !== 'mouse' ||
    event.button !== 0 ||
    !event.isPrimary ||
    !(target instanceof Element) ||
    !target.closest('.diagram-viewport') ||
    target.closest('g.node, g.rough-node') ||
    getEditableEdge(target) ||
    target.closest('a, button, input, select, textarea') ||
    (stage.scrollWidth <= stage.clientWidth && stage.scrollHeight <= stage.clientHeight)
  ) {
    return
  }

  previewDragState = {
    pointerId: event.pointerId,
    startClientX: event.clientX,
    startClientY: event.clientY,
    startScrollLeft: stage.scrollLeft,
    startScrollTop: stage.scrollTop,
  }
  stage.setPointerCapture(event.pointerId)
  stage.focus({ preventScroll: true })
  event.preventDefault()
}

let clickRevision = 0
function handlePreviewClick(event: MouseEvent) {
  const revision = ++clickRevision
  if (connectionMode.value || !isDiagramInteractionCurrent() || !(event.target instanceof Element)) return
  if (suppressNextDragClick) {
    suppressNextDragClick = false
    event.preventDefault()
    return
  }
  const node = getEditableNode(event.target)
  if (linking.value) {
    endLink(node?.dataset.id)
    return
  }
  if (event.button !== 0 || event.defaultPrevented) return
  if (event.target.closest('a, button, input, select, textarea')) return
  if (!dragMode.value && !isFullscreen.value && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
    // When the canvas captured the pointer, the click targets the stage.
    const hit = event.target === previewStage.value ? document.elementFromPoint(event.clientX, event.clientY) : event.target
    const offset = node ? editableNodes.value.get(node.dataset.id!)?.offset : undefined
    const line = previewSourceLine(props.activeDiagramCode, event, offset, hit)
    if (line) emit('previewLine', line, !!node)
  }
  if (!node) {
    if (!event.shiftKey && !event.ctrlKey && !event.metaKey) clearNodeSelection()
    return
  }

  const nodeId = node.dataset.id
  if (!nodeId) return
  if (event.shiftKey || event.ctrlKey || event.metaKey) {
    event.preventDefault()
    toggleNodeSelection(nodeId)
  } else {
    setNodeSelection(nodeId)
  }
  // Pointerdown already focused the node. For click-only input, focus just
  // the final selection, without stealing focus from a newly opened editor.
  const active = document.activeElement
  if (node !== active) queueMicrotask(() => {
    if (revision === clickRevision && active === document.activeElement && node.isConnected)
      node.focus({ preventScroll: true })
  })
}

function toggleMode(mode: DragMode) {
  if (!previewReady.value || (mode === 'edge' ? !isFlowchart.value : !supportsNodes.value)) return
  cancelNodeDrag()
  colorBarOpen.value = false
  dragMode.value = dragMode.value === mode ? null : mode
}

function getEditableNode(target: EventTarget | null): SVGGElement | null {
  if (!(target instanceof Element)) return null
  const node = target.closest<SVGGElement>('g.is-node-editable[data-id]')
  return node?.dataset.id && findEditableNodeById(node.dataset.id) === node ? node : null
}

function markSelected(node: SVGGElement, selected: boolean) {
  node.classList.toggle('is-node-selected', selected)
  node.setAttribute('aria-pressed', String(selected))
}

function clearNodeSelection() {
  for (const id of selectedNodeIds) {
    const node = findEditableNodeById(id)
    if (node) markSelected(node, false)
  }
  selectedNodeIds.clear()
}

function setNodeSelection(id: string) {
  if (selectedNodeIds.size === 1 && selectedNodeIds.has(id)) return
  clearNodeSelection()
  toggleNodeSelection(id)
}

function toggleNodeSelection(id: string) {
  const node = findEditableNodeById(id)
  if (!node) return
  const selected = !selectedNodeIds.delete(id)
  if (selected) selectedNodeIds.add(id)
  markSelected(node, selected)
}

function selectNodeForContextMenu(id: string | null) {
  if (!id) clearNodeSelection()
  else if (!selectedNodeIds.has(id)) setNodeSelection(id)
}

function startNodeDrag(event: PointerEvent, sourceNode: SVGGElement, mode: DragMode) {
  const stage = previewStage.value
  const sourceNodeId = sourceNode.dataset.id
  if (!stage || !sourceNodeId) return

  cancelNodeDrag()
  nodeDrag.value = {
    mode,
    pointerId: event.pointerId,
    sourceNodeId,
    sourceNode,
    startClientX: event.clientX,
    startClientY: event.clientY,
    clientX: event.clientX,
    clientY: event.clientY,
    active: false,
    targetNode: null,
  }
  stage.setPointerCapture(event.pointerId)
  const focusTarget = mode === 'edge' ? stage : sourceNode
  focusTarget.focus({ preventScroll: true })
}

function updateNodeDrag(event: PointerEvent): boolean {
  const drag = nodeDrag.value
  if (!drag || event.pointerId !== drag.pointerId) return false
  if (!drag.active && Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) < 5) return true
  drag.active = true
  drag.clientX = event.clientX
  drag.clientY = event.clientY
  const hoveredNode = getEditableNode(document.elementFromPoint(event.clientX, event.clientY))
  let targetNode = hoveredNode?.dataset.id === drag.sourceNodeId ? null : hoveredNode
  if (drag.mode === 'sort' && isMindmapDiagram.value && targetNode) {
    const sourceIndex = getMindmapNodeIndexFromDomId(drag.sourceNodeId)
    const targetIndex = getMindmapNodeIndexFromDomId(targetNode.dataset.id ?? '')
    const structure = mindmapNodeOptions.value
    if (sourceIndex === null || targetIndex === null || sourceIndex === 0 || targetIndex === 0 ||
        structure[sourceIndex]?.parentIndex !== structure[targetIndex]?.parentIndex) targetNode = null
  }
  if (drag.targetNode !== targetNode) {
    const highlight = 'is-' + drag.mode + '-drop-target'
    drag.targetNode?.classList.remove(highlight)
    targetNode?.classList.add(highlight)
    drag.targetNode = targetNode
  }
  event.preventDefault()
  return true
}

function cancelNodeDrag(event?: PointerEvent) {
  const drag = nodeDrag.value
  if (!drag || (event && event.pointerId !== drag.pointerId)) return
  drag.targetNode?.classList.remove('is-' + drag.mode + '-drop-target')
  nodeDrag.value = null
  const stage = previewStage.value
  if (stage?.hasPointerCapture(drag.pointerId)) stage.releasePointerCapture(drag.pointerId)
}

function handlePreviewPointerUp(event: PointerEvent) {
  const drag = nodeDrag.value
  if (!drag) return stopPreviewDrag(event)
  if (event.pointerId !== drag.pointerId) return
  const { sourceNodeId, mode, active } = drag
  const targetNodeId = drag.targetNode?.dataset.id
  cancelNodeDrag(event)
  if (!active) {
    if (mode === 'edge' && !connectionMode.value) {
      suppressNextDragClick = true
      window.setTimeout(() => { suppressNextDragClick = false }, 0)
      beginLink(sourceNodeId)
    }
    return
  }
  event.preventDefault()
  if (mode === 'edge') {
    if (targetNodeId) emit('connectNodes', sourceNodeId, targetNodeId)
    return
  }
  suppressNextDragClick = true
  window.setTimeout(() => { suppressNextDragClick = false }, 0)
  if (targetNodeId) {
    if (isMindmapDiagram.value) {
      const from = getMindmapNodeIndexFromDomId(sourceNodeId)
      const to = getMindmapNodeIndexFromDomId(targetNodeId)
      if (from !== null && to !== null) {
        const size = mindmapNodeOptions.value[from]?.subtreeSize ?? 1
        setPendingNodeFocus(`node_${to > from ? to - size : to}`)
        clearNodeSelection()
      }
    } else setPendingNodeFocus(sourceNodeId)
    emit('reorderNode', sourceNodeId, targetNodeId)
  }
}

function handlePreviewPointerCancel(event: PointerEvent) {
  if (nodeDrag.value) cancelNodeDrag(event)
  else stopPreviewDrag(event)
}

function openNodeLabelEditor(nodeId?: string | null) {
  if (!nodeId || !isDiagramInteractionCurrent() || isDraggingPreview.value) return
  const node = editableNodes.value.get(nodeId)
  if (!node) return
  const position = getInlineNodeEditorPosition(nodeId, undefined, node.label)
  if (!position) return

  closeInlineNodeEditor(false)
  setPendingNodeFocus(nodeId)
  closeContextMenu()
  node.element.classList.add('is-inline-editing')
  inlineEditingNode.value = { nodeId, label: node.label, ...position }
  void nextTick().then(() => {
    syncInlineNodeEditorPosition()
    inlineNodeEditorInput.value?.focus({ preventScroll: Boolean(props.draftNode) })
    inlineNodeEditorInput.value?.select()
  })
}

function closeInlineNodeEditor(restoreFocus = true) {
  const nodeId = inlineEditingNode.value?.nodeId
  if (nodeId) findEditableNodeById(nodeId)?.classList.remove('is-inline-editing')
  inlineEditingNode.value = null
  if (restoreFocus) schedulePendingNodeFocusRestore()
}

function cancelNewNode(restoreFocus: boolean) {
  const draft = props.draftNode
  if (!draft) return
  closeInlineNodeEditor(false)
  cancelPendingFocus()
  if (restoreFocus && draft.parent) anchorInsertion(draft.parent, draft.parent)
  emit('cancelInsert')
}

// A draft may temporarily pan to expose the input. On confirm or cancel,
// restore the parent's pre-Tab position rather than the temporary one.
let draftAnchor: { parent: string; before: DOMRect } | undefined
function anchorInsertion(id: string, parent: string) {
  const before = locked.value && draftAnchor?.parent === parent
    ? draftAnchor.before : findEditableNodeById(parent)?.getBoundingClientRect()
  draftAnchor = undefined
  pendingNode = { id, insertion: { parent, before } }
}

function handleInlineNodeEditorKeydown(event: KeyboardEvent) {
  event.stopPropagation()
  if (isComposingKey(event)) return

  if (event.key === 'Escape') {
    event.preventDefault()
    if (props.draftNode) cancelNewNode(true)
    else if (inlineEditingNode.value?.text) {
      closeInlineNodeEditor(false)
      previewStage.value?.focus({ preventScroll: true })
    } else closeInlineNodeEditor()
    return
  }

  if (event.key === 'Enter' && (!event.shiftKey || inlineEditingNode.value?.text)) {
    event.preventDefault()
    saveInlineNodeLabel()
  }
}

// Blur runs before a thumbnail click. Commit against this block synchronously,
// and leave focus with the control the user just chose.
function saveInlineNodeLabel(restoreFocus = true) {
  const editor = inlineEditingNode.value
  if (!editor) return true
  const type = editor.text?.jsonType
  const label = type === 'string' ? editor.label : editor.label.trim()
  if (!label && restoreFocus && !type) return false
  if (editor.text) {
    const { original, apply } = editor.text
    if ((type || label) && label !== editor.text.label) {
      const next = !type && /[\r\n]/.test(label) ? null : apply(label)
      if (type && next == null) editor.error = type === 'boolean' ? '请填是、否、true 或 false' : '请输入数字，如 480 或 480.50'
      if (editor.error || !isDiagramInteractionCurrent() || !props.editPreviewText(original, next)) {
        inlineNodeEditorInput.value?.focus()
        return false
      }
    }
    closeInlineNodeEditor(false)
    if (restoreFocus) previewStage.value?.focus({ preventScroll: true })
    return true
  }
  const renamed = label !== editableNodes.value.get(editor.nodeId)?.label
  if (props.draftNode && !restoreFocus && (!label || !renamed)) {
    cancelNewNode(false)
    return true
  }
  if (label && (renamed || props.draftNode) &&
      (!isDiagramInteractionCurrent() || !props.editNodeLabel(editor.nodeId, label))) {
    inlineNodeEditorInput.value?.focus()
    return false
  }
  if (!restoreFocus) cancelPendingFocus()
  else if (props.draftNode?.parent) anchorInsertion(editor.nodeId, props.draftNode.parent)
  closeInlineNodeEditor(restoreFocus)
  return true
}

const foldedBranches = computed(() => isMindmapDiagram.value ? getMindmapFoldedCounts(props.activeDiagramCode) : new Map<number, number>())
const contextFoldedCount = computed(() => foldedBranches.value.get(contextIndex.value) ?? 0)
const canFoldContextNode = computed(() =>
  contextFoldedCount.value > 0 || (mindmapNodeOptions.value[contextIndex.value]?.subtreeSize ?? 0) > 1,
)
function toggleContextBranch() {
  const id = contextMenu.value?.nodeId
  if (!id || !canFoldContextNode.value) return
  setPendingNodeFocus(id)
  closeContextMenu()
  clearNodeSelection()
  emit('toggleBranch', id)
}

function contextSibling(direction: -1 | 1) {
  return mindmapSibling(mindmapNodeOptions.value, contextIndex.value, direction)
}
function shiftContextNode(direction: -1 | 1) {
  const nodeId = contextMenu.value?.nodeId
  const neighbor = contextSibling(direction)
  if (!nodeId || !neighbor) return
  setPendingNodeFocus(`node_${direction === -1 ? neighbor.index : contextIndex.value + neighbor.subtreeSize}`)
  closeContextMenu()
  clearNodeSelection()
  emit('shiftNode', nodeId, direction)
}

function openNodeAnnotation() {
  const id = contextMenu.value?.nodeId
  if (!id || !isDiagramInteractionCurrent()) return
  const label = editableNodes.value.get(id)?.label
  const value = isMindmapDiagram.value ? readMindmapNodeAnnotation(props.activeDiagramCode, id) : readFlowchartNodeAnnotation(props.activeDiagramCode, id)
  setPendingNodeFocus(id)
  closeContextMenu()
  note.value = { id, label: label ?? id, value, original: props.activeDiagramCode }
}

function toggleColors() {
  if (!colorBarOpen.value) {
    cancelNodeDrag()
    dragMode.value = null
  }
  colorBarOpen.value = !colorBarOpen.value
  colorButton.value?.focus({ preventScroll: true })
}

function openNodeAppearance() {
  const ids = selectedIds.value
  if (!ids.length || !isFlowchart.value || !isDiagramInteractionCurrent()) return
  setPendingNodeFocus(ids[0])
  closeContextMenu()
  appearance.value = { ids, label: nodeCaption(ids[0]), initial: selectedAppearance.value, original: props.activeDiagramCode }
}

function styleSelectedNodes(change: NodeStyleChange) {
  if (!isDiagramInteractionCurrent() || !isFlowchart.value || props.draftNode || !selectedIds.value.length) return
  styledSource = props.styleNodes(selectedIds.value, change)
}

function openNodeInspector() {
  const nodeId = contextMenu.value?.nodeId
  if (!nodeId) return
  const label = editableNodes.value.get(nodeId)?.label
  if (label === undefined) return
  setPendingNodeFocus(nodeId)
  closeContextMenu()
  editingNode.value = { mode: 'view', nodeId, label }
}

// Native dialogs focus the first control (Cancel for deletion). Select the
// placeholder for insertion only, once Vue has mounted the matching form.
watch(editingNode, async action => {
  if (!action) return
  await nextTick() // v-model assigns the initial value in the mounted hook.
  if (editingNode.value !== action) return
  nodeEditorDialog.value?.showModal()
  if (action.mode === 'insert') nodeEditorInput.value?.select()
})

function openEdgeLabelEditor(target = getEditableEdge(contextMenu.value?.invoker ?? null)) {
  hideEdgeTools()
  if (!target || !isDiagramInteractionCurrent()) return
  closeContextMenu()
  clearNodeSelection()
  edgeLabelDialog.value?.open(target.edge, target.anchor, target.element, target.wire)
}

function handlePreviewDoubleClick(event: MouseEvent) {
  if (connectionMode.value || sortMode.value || !isDiagramInteractionCurrent()) return
  const node = getEditableNode(event.target)
  if (node) {
    event.preventDefault()
    openNodeLabelEditor(node.dataset.id)
    return
  }
  const edge = edgeAtPointer(event)
  if (edge) {
    event.preventDefault()
    openEdgeLabelEditor(edge)
    return
  }
  const hit = event.target === previewStage.value ? document.elementFromPoint(event.clientX, event.clientY) : event.target
  if (!(hit instanceof Element) || !diagramElement.value?.contains(hit) || props.draftNode || props.isExporting) return
  const text = previewTextEdit(props.activeDiagramCode, event, hit)
  if (!text) return
  const position = getInlineNodeEditorPosition('', text)
  if (!position) return
  event.preventDefault()
  window.getSelection()?.removeAllRanges()
  cancelPendingFocus()
  inlineEditingNode.value = { nodeId: '', label: text.label, text, ...position }
  nextTick(() => {
    inlineNodeEditorInput.value?.focus({ preventScroll: true })
    inlineNodeEditorInput.value?.select()
  })
}

function closeNodeEditor() {
  nodeEditorDialog.value?.close()
}

function handleNodeEditorClose() {
  if (nodeEditorDialog.value?.open) return
  const mode = editingNode.value?.mode
  editingNode.value = null
  if (mode === 'view' || mode === 'insert') schedulePendingNodeFocusRestore()
}

function switchNodeInspectorToEdit() {
  const edit = editingNode.value
  if (!edit || edit.mode !== 'view') return
  closeNodeEditor()
  openNodeLabelEditor(edit.nodeId)
}

function submitNodeDialog() {
  const edit = editingNode.value
  if (!edit || !isDiagramInteractionCurrent()) return
  if (edit.mode === 'move') return confirmMoveNode(edit)
  if (edit.mode === 'delete') {
    closeNodeEditor()
    clearNodeSelection()
    return emit('deleteNodes', edit.nodeIds)
  }
  if (edit.mode !== 'insert' || !edit.label.trim()) return
  // Keep intentional internal line breaks, dropping accidental empty edge lines.
  const label = edit.label.trim()
  if (edit.edge) {
    const id = props.insertStep(edit.edge, label)
    if (id) setPendingNodeFocus(id)
  } else if (!insertAndFocus(edit.shape, label, edit.afterNodeId, edit.relation)) return nodeEditorInput.value?.focus()
  closeNodeEditor()
}

function canOpenDiagramContextMenu() {
  return supportsNodes.value && isDiagramInteractionCurrent()
}

function isDiagramInteractionCurrent() {
  return previewReady.value && preparedDiagramCode === props.activeDiagramCode
}

const shapeMenu = ref(false)
const currentShape = computed(() => {
  const id = contextMenu.value?.nodeId
  return id && isFlowchart.value ? flowchartShapeRange(props.activeDiagramCode, id)?.shape : undefined
})

function showShapeMenu() {
  contextMenuElement.value?.focus({ preventScroll: true })
  shapeMenu.value = true
  void nextTick(focusMenu)
}

async function changeShape(id: string, shape: FlowchartNodeShape) {
  closeContextMenu(true)
  if (!isDiagramInteractionCurrent()) return
  const source = props.activeDiagramCode
  const next = updateFlowchartNodeShape(source, id, shape)
  if (await props.applyFlowEdit(source, next)) setPendingNodeFocus(id)
}

const branchFrom = ref<string>()
async function addBranch(condition: string, name: string, target: string | null) {
  const from = branchFrom.value
  if (!from || !isDiagramInteractionCurrent()) return false
  const source = props.activeDiagramCode
  const before = findEditableNodeById(from)?.getBoundingClientRect()
  const created = target ? null : insertFlowchartNode(source, 'rectangle', name, from)
  const to = target ?? created?.nodeId
  const connected = target ? insertFlowchartEdge(source, from, target) : created?.source
  if (!connected || !to) return false
  const next = labelNewBranch(connected, { fromNodeId: from, toNodeId: to }, condition)
  if (!await props.applyFlowEdit(source, next, '已添加分支，可撤销。')) return false
  pendingNode = created ? { id: to, insertion: { parent: from, before } } : { id: from }
  return true
}

async function makeDecisionPair() {
  const id = selectedIds.value[0]
  if (!id || !isDiagramInteractionCurrent()) return
  const source = props.activeDiagramCode
  const pair = insertDecisionPair(source, id)
  const before = findEditableNodeById(id)?.getBoundingClientRect()
  if (!pair || !await props.applyFlowEdit(source, pair.source, '已生成两个分支，双击结果节点可改名。')) return
  pendingNode = { id, insertion: { parent: id, before, children: pair.children } }
}
const selectedShape = computed(() => isFlowchart.value && selectedIds.value.length === 1
  ? flowchartShapeRange(props.activeDiagramCode, selectedIds.value[0])?.shape : undefined)
const decision = computed(() => selectedShape.value === 'diamond'
  ? decisionTools(flowchartStructure(props.activeDiagramCode), selectedIds.value[0]) : undefined)

function followBranch(id: string) {
  if (!isDiagramInteractionCurrent()) return
  locateNode(id)
  findEditableNodeById(id)?.focus({ preventScroll: true })
}

function locateShapeSource(id: string) {
  closeContextMenu()
  const source = props.activeDiagramCode
  const offset = editableNodes.value.get(id)?.offset
  if (offset === undefined) emit('locateSource')
  else emit('previewLine', source.slice(0, offset).split(/\r?\n/).length, false)
}

const quickAnchor = computed(() => {
  const id = selectedIds.value.at(-1)
  if (id && previewReady.value && supportsNodes.value && !linking.value && !dragMode.value && !nodeDrag.value &&
      !isDraggingPreview.value && !editingNode.value && !inlineEditingNode.value && !props.draftNode &&
      !colorBarOpen.value && (!contextMenu.value || selectedMenuOpen.value)) return findEditableNodeById(id)
})

// Teach once per tab. Storage may be disabled in offline/private browsing.
const hintKey = 'mermaid-image-studio:node-hint:v1'
const showNodeHint = ref(false)
let hintSeen = false
watch(() => !!quickAnchor.value && selectedIds.value.length === 1, (visible, _, cleanup) => {
  if (!visible || hintSeen) return
  hintSeen = true
  try {
    if (sessionStorage.getItem(hintKey)) return
    sessionStorage.setItem(hintKey, '1')
  } catch { /* Keep the in-memory flag. */ }
  showNodeHint.value = true
  const timer = window.setTimeout(() => { showNodeHint.value = false }, 6000)
  cleanup(() => {
    window.clearTimeout(timer)
    showNodeHint.value = false
  })
})

function dismissQuickBar() {
  const anchor = quickAnchor.value
  clearNodeSelection()
  anchor?.focus({ preventScroll: true })
}

function openSelectedNodeMenu(event: Event, shapes = false) {
  if (!canOpenDiagramContextMenu()) return
  const id = selectedNodeIds.values().next().value ?? null
  if ((!id && !isFlowchart.value) || !(event.currentTarget instanceof HTMLElement)) return
  if (event.currentTarget === contextMenu.value?.invoker) {
    if (event.type === 'keydown') focusMenu()
    else closeContextMenu(true)
    return
  }
  const rect = event.currentTarget.getBoundingClientRect()
  const keyboard = !(event instanceof MouseEvent) || !event.detail
  void openContextMenu(rect.left, rect.bottom + 4, id, null, event.currentTarget, keyboard || shapes || !!event.currentTarget.closest(".node-quick"), shapes)
}

async function openContextMenu(
  clientX: number,
  clientY: number,
  nodeId: string | null,
  edge: FlowchartEdge | null,
  invoker: HTMLElement | SVGElement | null,
  enter = true,
  shapes = false,
) {
  const current = { invoker, nodeId, edge, nodeIds: !edge && nodeId ? [...selectedNodeIds] : [] }
  shapeMenu.value = shapes
  contextMenu.value = current
  await nextTick()
  const menu = contextMenuElement.value
  const panel = previewPanel.value
  if (!menu || !panel || contextMenu.value !== current) return
  if (menuPopover && !menu.matches(':popover-open')) {
    const source = invoker instanceof HTMLElement ? invoker : previewStage.value
    // TypeScript 5.9 predates the optional source parameter.
    const popover: { showPopover(options?: { source: HTMLElement }): void } = menu
    popover.showPopover(source ? { source } : undefined)
  }
  // Keep the menu inside the visible part of the preview, even in fullscreen.
  const rect = panel.getBoundingClientRect()
  const clamp = (point: number, start: number, end: number, size: number) =>
    Math.max(Math.max(0, start) + 8, Math.min(point, end - size - 8))
  menu.style.left = clamp(clientX, rect.left, Math.min(rect.right, innerWidth), menu.offsetWidth) + 'px'
  menu.style.top = clamp(clientY, rect.top, Math.min(rect.bottom, innerHeight), menu.offsetHeight) + 'px'
  if (enter) focusMenu()
  else invoker?.focus({ preventScroll: true })
}

function focusMenu() {
  const menu = contextMenuElement.value
  if (menu) (menu.querySelector<HTMLButtonElement>('button:enabled') ?? menu).focus({ preventScroll: true })
}

function closeContextMenu(restoreFocus = false) {
  const current = contextMenu.value
  if (!current) return
  contextMenu.value = null
  if (menuPopover) contextMenuElement.value?.hidePopover()
  if (restoreFocus) current.invoker?.focus({ preventScroll: true })
}

function onMenuToggle(event: Event) {
  if ((event as ToggleEvent).newState === 'closed') contextMenu.value = null
}

function handlePreviewContextMenu(event: MouseEvent) {
  if (!canOpenDiagramContextMenu() || !(event.target instanceof Element)) return
  if (event.target.closest('a, button, input, select, textarea')) return

  const node = getEditableNode(event.target)
  if (!node && event.target.closest('g.node, g.rough-node')) return
  // macOS delivers Ctrl + primary click as a contextmenu instead of a click.
  if (event.button === 0 && event.ctrlKey && node?.dataset.id) {
    event.preventDefault()
    toggleNodeSelection(node.dataset.id)
    return
  }
  const edge = node ? null : edgeAtPointer(event)
  if (!node && !edge && !event.target.closest('.diagram-viewport')) return
  const id = node?.dataset.id ?? null
  selectNodeForContextMenu(id)
  event.preventDefault()
  void openContextMenu(event.clientX, event.clientY, id, edge?.edge ?? null, node ?? edge?.element ?? previewStage.value)
}

const paintDialog = ref<HTMLDialogElement>()
const paintTarget = shallowRef<{ source: string; edge: FlowchartEdge }>()
const paint = ref({ color: '#ef4444', width: 3 })
const paintState = computed(() => paintTarget.value && edgePaintState(paintTarget.value.source, paintTarget.value.edge))

const lineType = ref(0)
const arrowType = ref(1)
const paintChanged = ref(false)
const originalOperator = computed(() => paintTarget.value && edgeOperator(paintTarget.value.source, paintTarget.value.edge))
const nextOperator = computed(() => edgeOperators[lineType.value]?.[arrowType.value])

function chooseRoute(route: typeof routeStyles[number]) {
  paint.value = { color:route.color, width:2 }
  paintChanged.value = true
  if (originalOperator.value) {
    lineType.value = route.dashed ? 1 : 0
    arrowType.value = 1
  }
}
function openEdgePaint(edge: FlowchartEdge) {
  closeContextMenu(true)
  paintTarget.value = { source: props.activeDiagramCode, edge }
  paint.value = { ...paintState.value?.managed?.paint ?? { color: '#ef4444', width: 3 } }
  paintChanged.value = false
  const arrow = originalOperator.value?.arrow ?? '-->'
  lineType.value = edgeOperators.findIndex(row => row.includes(arrow))
  arrowType.value = edgeOperators[lineType.value].indexOf(arrow)
  paintDialog.value?.showModal()
}

async function saveEdgePaint(reset = false) {
  if (!paintTarget.value || !paintState.value) return
  const { source, edge } = paintTarget.value
  const changed = !reset && originalOperator.value && originalOperator.value.arrow !== nextOperator.value
  let next = changed ? updateEdgeOperator(source, edge, nextOperator.value) : source
  if (next && (!changed || paintChanged.value)) next = updateEdgePaint(next, edge, reset ? null : paint.value)
  if (next === source || await props.applyFlowEdit(source, next)) paintDialog.value?.close()
}

watch(() => props.activeDiagramCode, () => {
  paintDialog.value?.close()
  finishPanel.value?.close()
})

const canSplitEdge = computed(() => {
  const edge = contextMenu.value?.edge
  return edge && canInsertFlowchartStep(props.activeDiagramCode, edge)
})
function locateContextEdge() {
  const edge = contextMenu.value?.edge
  closeContextMenu()
  if (edge) emit('locateEdge', edge)
}

function openInsertNodeEditor(shape: FlowchartNodeShape, relation: 'child' | 'sibling' = 'child', direct?: FlowchartEdge) {
  const afterNodeId = contextMenu.value?.nodeId ?? null
  if (isMindmapDiagram.value && (!afterNodeId || (relation === 'sibling' && afterNodeId === 'node_0'))) return
  if (afterNodeId) setPendingNodeFocus(afterNodeId)
  const edge = direct ?? contextMenu.value?.edge ?? undefined
  closeContextMenu()
  const label = edge ? '' : relation === 'child' ? '新节点' : '新同级节点'
  editingNode.value = { mode: 'insert', edge, afterNodeId, shape, label, relation }
}

function quickInsert() {
  closeContextMenu()
  insertAndFocus('rectangle', '新节点', null, 'child', true)
}

function createKeyboardNode(nodeId: string, relation: 'child' | 'sibling') {
  insertAndFocus('rectangle', '新节点', nodeId, relation, true)
}

const keepEditingScale = ref(true)
function fitWholeChart() {
  keepEditingScale.value = false
  updatePreviewZoom('fit')
}
function insertAndFocus(shape: FlowchartNodeShape, label: string, parent: string | null, relation: 'child' | 'sibling', edit = false, branchLabel?: string) {
  const before = parent ? findEditableNodeById(parent)?.getBoundingClientRect() : undefined
  const previous = props.canvasOnly && parent && keepEditingScale.value && previewZoom.value === 'fit' && props.preview
    ? (getPaintedDiagramRect()?.width ?? 0) / props.preview.dimensions.width : 0
  const id = props.insertNode(shape, label, parent, relation, edit, branchLabel)
  if (id && previous > 0) previewZoom.value = previous
  draftAnchor = id && locked.value && edit && parent && before ? { parent, before } : undefined
  if (id) pendingNode = { id, insertion: { parent, before, edit } }
  return id
}

function openMoveNodeDialog() {
  const nodeId = contextMenu.value?.nodeId
  const nodeIndex = contextIndex.value
  const first = moveTargetOptions.value[0]
  if (!nodeId || !first) return
  closeContextMenu(true)
  editingNode.value = { mode: 'move', nodeId, nodeIndex, targetIndex: first.index }
}

function confirmMoveNode(moving: MindmapMoveState) {
  if (moving.targetIndex === null) return
  const nodeId = moving.nodeId
  const targetNodeId = `node_${moving.targetIndex}`
  const structure = mindmapNodeOptions.value
  const target = structure[moving.targetIndex]
  const branch = structure[moving.nodeIndex]
  if (target && branch) {
    const end = target.index + target.subtreeSize
    const restored = foldedBranches.value.get(target.index) ?? 0
    setPendingNodeFocus(`node_${end + restored - (end > branch.index ? branch.subtreeSize : 0)}`)
    clearNodeSelection()
  }
  closeNodeEditor()
  emit('moveNode', nodeId, targetNodeId)
}

function deleteContextNode() {
  const nodeId = contextMenu.value?.nodeId
  if (!nodeId) return
  const label = editableNodes.value.get(nodeId)?.label ?? nodeId
  const nodeIndex = isMindmapDiagram.value ? getMindmapNodeIndexFromDomId(nodeId) : null
  const subtreeSize = nodeIndex === null
    ? 1
    : (mindmapNodeOptions.value[nodeIndex]?.subtreeSize ?? 1)
  const containsFoldedBranch = nodeIndex !== null && [...foldedBranches.value.keys()].some(index => index >= nodeIndex && index < nodeIndex + subtreeSize)
  const suffix = isMindmapDiagram.value
    ? containsFoldedBranch ? '及其全部下级内容（包括折叠分支）' : subtreeSize > 1
      ? `及其 ${subtreeSize - 1} 个下级节点`
      : ''
    : '及其相关连线'
  closeContextMenu(true)
  editingNode.value = { mode: 'delete', nodeIds: [nodeId], label, suffix }
}

function deleteSelectedNodes() {
  const ids = contextMenu.value?.nodeIds ?? []
  if (ids.length < 2 || !canDeleteSelectedNodes.value) return

  closeContextMenu(true)
  editingNode.value = {
    mode: 'delete', nodeIds: ids, label: `已选 ${ids.length} 个节点`,
    suffix: isMindmapDiagram.value ? '；选中父节点时会连同其整棵子树' : '及其相关连线',
  }
}

function deleteContextEdge() {
  const edge = contextMenu.value?.edge
  if (!edge) return
  closeContextMenu()
  emit('deleteEdge', edge.fromNodeId, edge.toNodeId, edge.occurrence ?? 0)
}

function handleContextMenuKeydown(event: KeyboardEvent) {
  if (isComposingKey(event)) return
  const menu = contextMenuElement.value
  if (!menu) return

  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeContextMenu(true)
    return
  }

  if (event.key === 'Tab') return closeContextMenu(true)
  if (nativeFocusGroup) return
  const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('button:enabled'))
  if (!items.length) return
  const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement)
  let nextIndex: number | null = null
  if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % items.length
  if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + items.length) % items.length
  if (event.key === 'Home') nextIndex = 0
  if (event.key === 'End') nextIndex = items.length - 1
  if (nextIndex === null) return

  event.preventDefault()
  items[nextIndex]?.focus({ preventScroll: true })
}

function handleContextMenuFocusout(event: FocusEvent) {
  if (
    !(event.relatedTarget instanceof Node) ||
    !contextMenuElement.value?.contains(event.relatedTarget)
  ) {
    closeContextMenu()
  }
}

function handleDocumentPointerDown(event: PointerEvent) {
  const target = event.target as Node
  if (!previewPanel.value?.contains(target)) cancelPendingFocus()
  if (linking.value && !previewStage.value?.contains(target) &&
      !(target instanceof Element && target.closest('.link-targets'))) linking.value = undefined
  if (contextMenu.value && !contextMenuElement.value?.contains(target) &&
      !(selectedMenuOpen.value && contextMenu.value.invoker?.contains(target))) {
    closeContextMenu()
  }
}

function dismissPreviewTransientState() {
  closeContextMenu()
  cancelNodeDrag()
  if (editingNode.value?.mode === 'move' || editingNode.value?.mode === 'delete') {
    closeNodeEditor()
    editingNode.value = null
  }
}

function releasePreviewInteractions() {
  dismissPreviewTransientState()
  closeInlineNodeEditor(false)
  stopPreviewDrag()
  cancelPendingZoomAnchor()
}

function prepareEditableNodes() {
  const nodes = diagramElement.value?.querySelectorAll<SVGGElement>('g.node[id], g.rough-node[id], g.node[data-id], g.mindmap-node[data-id]') ?? []
  const mindmap = isMindmapDiagram.value
  const candidates = Array.from(nodes, (node, index) => ({
    node,
    nodeId: mindmap
      ? (node.id ? getMindmapNodeIdFromDomId(node.ownerSVGElement?.id ?? '', node.id) : `node_${index}`)
      : (node.dataset.id ?? getFlowchartNodeIdFromDomId(node.ownerSVGElement?.id ?? '', node.id)),
  }))
  const prepared = new Map<string, EditableNode>()
  const ids = indexFlowchartNodes(candidates.flatMap(({ nodeId }) => nodeId ? [nodeId] : []))
  const ranges = mindmap ? null : flowchartLabelRanges(props.activeDiagramCode, new Set(ids.keys()))
  for (const { node, nodeId } of candidates) {
    if (!nodeId || !ids.get(nodeId) || node.closest('a') || (!mindmap && !isEditableFlowchartNodeId(nodeId))) continue
    // Reuse the parsed location for every click until this SVG is replaced.
    const range = mindmap ? mindmapNodeOptions.value[getMindmapNodeIndexFromDomId(nodeId) ?? -1] : ranges?.get(nodeId)
    if (!range) continue
    const { label } = range
    const offset = 'lineStart' in range ? range.lineStart : range.start
    prepared.set(nodeId, { id: nodeId, label, offset, element: node })
    markSelected(node, selectedNodeIds.has(nodeId))
    node.dataset.id = nodeId
    node.classList.add('is-node-editable')
    node.setAttribute('tabindex', '0')
    node.setAttribute('focusable', 'true')
    node.setAttribute('role', 'button')
    const keyboardHint = mindmap
      ? nodeId === 'node_0'
        ? '按 Enter 或 Tab 新建子节点并编辑'
        : '按 Enter 新建同级、按 Tab 新建子节点并编辑，双击编辑文字'
      : '按 Enter 新建同级、按 Tab 新建下级并编辑，双击编辑文字'
    if (mindmap && foldedBranches.value.has(getMindmapNodeIndexFromDomId(nodeId) ?? -1)) {
      node.classList.add('is-branch-folded')
      node.setAttribute('title', '下级分支已折叠，可右键展开')
    }
    const sortHint = mindmap ? '' : '；排序模式中可拖动到同级节点前方'
    node.setAttribute(
      'aria-label',
      `节点：${label.replace(/\s+/g, ' ') || nodeId}；${keyboardHint}${sortHint}；按 Shift/Ctrl/Cmd+点击多选，按 Cmd/Ctrl+退格删除选中节点，按 Shift+F10 打开菜单`,
    )
  }
  editableNodes.value = prepared
  for (const id of selectedNodeIds) if (!prepared.has(id)) selectedNodeIds.delete(id)
  if (!mindmap && diagramElement.value) {
    for (const id of ids.keys()) if (!prepared.has(id)) ids.set(id, false)
    prepareEditableEdges(diagramElement.value, ids)
  }
  preparedDiagramCode = props.activeDiagramCode
}

type HoverEdge = NonNullable<ReturnType<typeof getEditableEdge>>
const hoverEdge = shallowRef<{target: HoverEdge; left:number; top:number}>()
let hideActions: number | undefined
function hideEdgeTools() {
  clearTimeout(hideActions)
  hideActions = undefined
  hoverEdge.value = undefined
}
function holdEdgeTools() { clearTimeout(hideActions); hideActions = undefined }
function leaveEdge() {
  clearTimeout(hideActions)
  hideActions = window.setTimeout(hideEdgeTools, 240)
}
watch([svgMarkup, dragMode, contextMenu], hideEdgeTools)
onBeforeUnmount(hideEdgeTools)
function revealEdge(event: PointerEvent) {
  if (event.buttons || dragMode.value || !isDiagramInteractionCurrent() || contextMenu.value || inlineEditingNode.value) return
  const hit = getEditableEdge(event.target)
  if (!hit) {
    if (hoverEdge.value && hideActions === undefined) leaveEdge()
    return
  }
  clearTimeout(hideActions)
  hideActions = undefined
  if (hit.element === hoverEdge.value?.target.element) return
  const bounds = previewStage.value!.getBoundingClientRect()
  hoverEdge.value = { target:hit, left:Math.min(bounds.right-190, Math.max(bounds.left+4,event.clientX-80)),
    top:event.clientY < bounds.top + 46 ? event.clientY+9 : event.clientY-42 }
}
function runEdgeAction(action: 'insert'|'edit'|'style') {
  const hit = hoverEdge.value?.target
  hideEdgeTools()
  if (!hit || !hit.element.isConnected || !isDiagramInteractionCurrent()) return
  if (action === 'insert') openInsertNodeEditor('rectangle','child',hit.edge)
  else if (action === 'style') openEdgePaint(hit.edge)
  else openEdgeLabelEditor(hit)
}
function handlePreviewPointerMove(event: PointerEvent) {
  if (linking.value) {
    linking.value = { id: linking.value.id, point: { x: event.clientX, y: event.clientY } }
    if (!previewDragState) return
  }
  revealEdge(event)
  if (updateNodeDrag(event)) return
  const stage = previewStage.value
  const drag = previewDragState
  if (!stage || !drag || event.pointerId !== drag.pointerId) return

  const deltaX = event.clientX - drag.startClientX
  const deltaY = event.clientY - drag.startClientY
  if (!isDraggingPreview.value && Math.hypot(deltaX, deltaY) < 4) return

  isDraggingPreview.value = true
  stage.scrollLeft = drag.startScrollLeft - deltaX
  stage.scrollTop = drag.startScrollTop - deltaY
  event.preventDefault()
}

function stopPreviewDrag(event?: PointerEvent) {
  const stage = previewStage.value
  const drag = previewDragState
  if (!drag || (event && event.pointerId !== drag.pointerId)) return

  if (isDraggingPreview.value) {
    suppressNextDragClick = true
    window.setTimeout(() => { suppressNextDragClick = false }, 0)
  }
  previewDragState = null
  isDraggingPreview.value = false
  if (stage?.hasPointerCapture(drag.pointerId)) stage.releasePointerCapture(drag.pointerId)
}

async function toggleFullscreen() {
  const panel = previewPanel.value
  if (!panel || fullscreenBusy.value) return
  if (fallbackFullscreenActive.value) {
    fallbackFullscreenActive.value = false
    return
  }
  if (document.fullscreenEnabled && panel.requestFullscreen) {
    const entering = document.fullscreenElement !== panel
    fullscreenBusy.value = true
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      if (entering) await panel.requestFullscreen()
      return
    } catch {
      if (!entering) return
    } finally {
      fullscreenBusy.value = false
    }
  }
  fallbackFullscreenActive.value = true
}

function handleFallbackFullscreenKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && !event.defaultPrevented && !previewPanel.value?.querySelector('dialog[open]') && !contextMenu.value) {
    fallbackFullscreenActive.value = false
  }
}

watch(fallbackFullscreenActive, (active, _, cleanup) => {
  if (!active) return
  const previous = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  window.addEventListener('keydown', handleFallbackFullscreenKeydown)
  cleanup(() => {
    document.body.style.overflow = previous
    window.removeEventListener('keydown', handleFallbackFullscreenKeydown)
  })
})

function syncFullscreenState() {
  nativeFullscreenActive.value = document.fullscreenElement === previewPanel.value
}

watch(isFullscreen, (active) => {
  closeContextMenu()
  startFullscreenHeaderTimer()
  resetPreviewAfterLayout(active)
})

function stopFullscreenHeaderTimer() {
  window.clearTimeout(fullscreenHeaderTimer)
  fullscreenHeaderHidden.value = false
}

function startFullscreenHeaderTimer() {
  stopFullscreenHeaderTimer()
  if (!isFullscreen.value) return
  fullscreenHeaderTimer = window.setTimeout(() => {
    // A focused form field must stay visible even while the pointer is idle.
    if (!linking.value && !colorBarOpen.value && !document.activeElement?.closest('.preview-header, .settings-bar')) fullscreenHeaderHidden.value = true
  }, 5_000)
}

function resetPreviewAfterLayout(focusStage: boolean) {
  stopPreviewDrag()
  cancelNodeDrag()
  cancelPendingZoomAnchor()
  nextTick(() => {
    window.requestAnimationFrame(() => {
      if (!locked.value) resetPreviewPosition()
      if (focusStage) previewStage.value?.focus({ preventScroll: true })
      else if (document.activeElement === document.body || previewPanel.value?.contains(document.activeElement)) {
        fullscreenButton.value?.focus({ preventScroll: true })
      }
    })
  })
}

function hasModifier(event: KeyboardEvent) {
  return event.ctrlKey || event.altKey || event.metaKey || event.shiftKey
}
// The original SVG can disappear before keyup. Ignore held Tab across the
// document and the new inline editor until the physical key is released.
function guardHeldTab(event: KeyboardEvent) {
  if (event.key !== 'Tab') return
  if (event.type === 'keyup' || !event.repeat || hasModifier(event) || isComposingKey(event)) return releaseTabGuard()
  event.preventDefault()
  event.stopPropagation()
}
function releaseTabGuard() {
  window.removeEventListener('keydown', guardHeldTab, true)
  window.removeEventListener('keyup', guardHeldTab, true)
}

function openKeyboardMenu(event: KeyboardEvent, stage: HTMLElement) {
  if (!canOpenDiagramContextMenu()) return
  const edge = getEditableEdge(event.target)
  const node = edge ? null : getEditableNode(event.target)
  if (!edge && !node && event.target instanceof Element && event.target.closest('g.node, g.rough-node')) return

  event.preventDefault()
  const id = node?.dataset.id ?? null
  selectNodeForContextMenu(id)
  const anchor = node ?? edge?.element ?? stage
  const rect = anchor.getBoundingClientRect()
  const offset = (size: number) => node ? Math.min(24, size / 2) : size / 2
  void openContextMenu(rect.left + offset(rect.width), rect.top + offset(rect.height), id, edge?.edge ?? null, anchor)
}

function scrollByKey(stage: HTMLElement, event: KeyboardEvent) {
  const { key } = event
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight'
  const page = key === 'PageUp' || key === 'PageDown'
  if (!horizontal && !page && key !== 'ArrowUp' && key !== 'ArrowDown') return
  const step = page ? Math.max(160, stage.clientHeight * 0.8) : event.shiftKey ? 240 : 80
  const axis = horizontal ? 'scrollLeft' : 'scrollTop'
  const before = stage[axis]
  // The browser clamps the scroll position. Hand the key back at an edge.
  stage[axis] += key === 'ArrowLeft' || key === 'ArrowUp' || key === 'PageUp' ? -step : step
  if (stage[axis] !== before) event.preventDefault()
}

function handlePreviewKeydown(event: KeyboardEvent) {
  const { key, altKey, ctrlKey, metaKey, shiftKey } = event
  if (key === 'Escape' && linking.value) {
    event.preventDefault()
    return endLink()
  }
  const stage = previewStage.value
  if (!stage || isComposingKey(event)) return

  if (key === 'Escape') {
    if (props.draftNode) cancelNewNode(true)
    else if (nodeDrag.value) cancelNodeDrag()
    else if (contextMenu.value) return
    else if (colorBarOpen.value && !inlineEditingNode.value && !isFullscreen.value) toggleColors()
    else if (quickAnchor.value) dismissQuickBar()
    else return
    event.preventDefault()
    return
  }
  if (key === 'Backspace' && (metaKey || ctrlKey) && !altKey && selectedNodeIds.size && isDiagramInteractionCurrent()) {
    event.preventDefault()
    event.stopPropagation()
    const ids = [...selectedNodeIds]
    closeContextMenu()
    clearNodeSelection()
    return emit('deleteNodes', ids)
  }
  if (key === 'F10' && altKey && !ctrlKey && !metaKey && !shiftKey && quickAnchor.value && !contextMenu.value) {
    event.preventDefault()
    return stage.querySelector<HTMLButtonElement>('.node-quick button:enabled')?.focus({ preventScroll: true })
  }
  if (key === 'ContextMenu' || (shiftKey && key === 'F10')) return openKeyboardMenu(event, stage)
  if (key !== 'Tab' && key !== 'Enter' && key !== ' ') return scrollByKey(stage, event)
  if (key !== ' ' && (hasModifier(event) || event.repeat)) return
  if (!isDiagramInteractionCurrent()) return

  const edge = key === 'Enter' && getEditableEdge(event.target)
  if (edge) {
    event.preventDefault()
    return openEdgeLabelEditor(edge)
  }
  const id = getEditableNode(event.target)?.dataset.id
  if (!id || connectionMode.value) return
  event.preventDefault()
  if (key === ' ') return
  if (key === 'Tab') {
    window.addEventListener('keydown', guardHeldTab, true)
    window.addEventListener('keyup', guardHeldTab, true)
  }
  const child = key === 'Tab' || (isMindmapDiagram.value && id === 'node_0')
  createKeyboardNode(id, child ? 'child' : 'sibling')
}

let lockedAnchor: { id: string; before: DOMRect } | undefined
watch(
  svgMarkup,
  async (nextSvg, previousSvg) => {
    releasePreviewInteractions()
    edgeLabelDialog.value?.close()
    await nextTick()
    clearOffset()
    prepareEditableNodes()
    if (nextSvg && previousSvg) restorePreviewPosition()
    if (revealId) { locateNode(revealId); revealId = undefined }
    if (historyNodeAnchor !== undefined) {
      pendingNode = undefined
      for (const anchor of historyNodeAnchor) {
        const id = anchor.tree && hasStableMindmapOrder(anchor.tree, mindmapNodeOptions.value) && editableNodes.value.has(anchor.id)
          ? anchor.id : resolveHistoryNode(anchor, searchableNodes.value)
        if (!id) continue
        setNodeSelection(id)
        pendingNode = { id, insertion: anchor.mindmap || locked.value ? { parent: id, before: anchor.before } : undefined }
        break
      }
      historyNodeAnchor = undefined
      if (!pendingNode) previewStage.value?.focus({ preventScroll: true })
    }
    const insertion = pendingNode?.insertion
    const parent = insertion?.parent && findEditableNodeById(insertion.parent)
    if (parent && insertion.before && pendingNode) {
      const children = locked.value ? [] : (insertion.children ?? [pendingNode.id])
        .map(findEditableNodeById).filter(node => !!node)
      alignAfterInsert(insertion.before, parent, children)
    } else if (locked.value && lockedAnchor) {
      const node = findEditableNodeById(lockedAnchor.id)
      if (node) alignAfterInsert(lockedAnchor.before, node)
    }
    lockedAnchor = undefined
    if (pendingNode?.insertion?.edit && props.draftNode) {
      openNodeLabelEditor(pendingNode.id)
      if (!inlineEditingNode.value) cancelNewNode(true)
    }
    schedulePendingNodeFocusRestore()
  },
  { flush: 'post' },
)

watch(() => props.activeDiagramIndex, () => {
  cancelPendingFocus()
  searchIndex.value = -1
  edgeLabelDialog.value?.close()
})
watch(() => props.errorMessage, error => { if (error) { visit.value = undefined; cancelPendingFocus() } })
watch([() => props.activeDiagramCode, () => props.activeDiagramIndex], ([source, index], [, previousIndex]) => {
  dismissPreviewTransientState()
  if (editingNode.value?.mode === 'insert' && editingNode.value.edge) closeNodeEditor()
  closeInlineNodeEditor(false)
  if (locked.value && (!isFlowchart.value || index !== previousIndex)) updatePreviewZoom('fit')
  const id = locked.value && selectedIds.value[0]
  const anchor = id && findEditableNodeById(id)
  lockedAnchor = id && anchor ? { id, before: anchor.getBoundingClientRect() } : undefined
  // Keep the whole batch selected across this edit only, never across diagrams.
  if (source !== styledSource || index !== previousIndex) clearNodeSelection()
  styledSource = undefined
  if (!isFlowchart.value || index !== previousIndex) colorBarOpen.value = false
  if (!supportsNodes.value || (connectionMode.value && !isFlowchart.value)) dragMode.value = null
})

function handleWindowResize() {
  dismissPreviewTransientState()
  syncInlineNodeEditorPosition()
}

function documentHasFocus() { return document.hasFocus() }

function handleWindowBlur() {
  releaseTabGuard()
  dismissPreviewTransientState()
  if (!props.draftNode) saveInlineNodeLabel(false)
}

const listeners = new AbortController()
onMounted(() => {
  const { signal } = listeners
  document.addEventListener('fullscreenchange', syncFullscreenState, { signal })
  document.addEventListener('pointerdown', handleDocumentPointerDown, { capture: true, signal })
  window.addEventListener('pointerup', handlePreviewPointerUp, { capture: true, signal })
  window.addEventListener('pointercancel', handlePreviewPointerCancel, { capture: true, signal })
  window.addEventListener('resize', handleWindowResize, { signal })
  window.addEventListener('blur', handleWindowBlur, { signal })
  prepareEditableNodes()
})

onBeforeUnmount(() => {
  releaseTabGuard()
  releasePreviewInteractions()
  listeners.abort()
  stopFullscreenHeaderTimer()
})
</script>

<template>
  <section
    ref="previewPanel"
    class="panel preview-panel"
    :class="{
      'is-fallback-fullscreen': fallbackFullscreenActive,
      'is-fullscreen-header-hidden': isFullscreen && fullscreenHeaderHidden,
    }"
    aria-labelledby="preview-title"
  >
    <header class="panel-header preview-header" @pointermove="startFullscreenHeaderTimer"
      @focusin="stopFullscreenHeaderTimer" @focusout="startFullscreenHeaderTimer">
      <div class="panel-title-wrap">
        <span class="panel-icon"><ImageIcon :size="18" /></span>
        <div class="preview-identity">
          <h2 id="preview-title" class="panel-title" :title="baseSizeLabel">{{ canvasOnly && isFlowchart ? '流程图画布' : '图片预览' }}</h2>
          <span v-if="showNodeHint && !contextMenu" class="output-size selection-hint" role="status">
            <span>双击编辑 · Esc 取消</span>
            <span>Tab {{ isMindmapDiagram ? '添加分支' : '添加下一步' }}</span>
          </span>
          <span v-else-if="outputSizeLabel" class="output-size">
            <Sparkles :size="14" />
            PNG {{ outputSizeLabel }}
          </span>
        </div>
      </div>

      <div class="export-actions">
        <button
          v-if="supportsNodes"
          class="button button--secondary sort-mode-button"
          type="button"
          :disabled="!previewReady"
          :aria-pressed="sortMode"
          :title="sortMode ? '关闭排序模式' : '拖动节点到同级节点前方调整顺序；可用撤销恢复'"
          @click="toggleMode('sort')"
        >
          <ArrowDownUp :size="16" />
          {{ sortMode ? '退出排序模式' : '排序模式' }}
        </button>
        <button
          v-if="isFlowchart"
          class="button button--secondary connection-mode-button"
          type="button"
          :disabled="!previewReady"
          :aria-pressed="connectionMode"
          :title="connectionMode ? '关闭连接模式，避免误操作' : '从起点拖到终点建立连线，箭头指向松开位置；连线后 Mermaid 会自动排版'"
          @click="toggleMode('edge')"
        >
          <Waypoints :size="16" />
          {{ connectionMode ? '退出连接模式' : '连接模式' }}
        </button>
        <span v-else-if="isMindmapDiagram" class="diagram-kind-label" aria-label="脑图层级编辑模式">
          <Waypoints :size="16" aria-hidden="true" />
          脑图层级编辑
        </span>
        <button
          ref="fullscreenButton"
          class="button button--secondary button--fullscreen"
          type="button"
          :disabled="fullscreenBusy"
          :aria-pressed="isFullscreen"
          :title="isFullscreen ? '退出全屏（也可按 Esc）' : '全屏预览'"
          @click="toggleFullscreen"
        >
          <Minimize2 v-if="isFullscreen" :size="16" />
          <Maximize2 v-else :size="16" />
          {{ isFullscreen ? '退出全屏' : '全屏预览' }}
        </button>
        <button v-if="isFlowchart" type="button" class="button rehearse" :disabled="!previewReady || !!draftNode"
          title="逐步演练流程，选择分支并查看走过的路径" aria-haspopup="dialog" @click="startRun">
          <CirclePlay :size="16" aria-hidden="true" />流程演练
        </button>
        <button v-if="isFlowchart" type="button" class="button finish" :disabled="!canExport || !!draftNode"
          title="检查流程和分支，再导出图片" @click="finishDrawing">
          <ListChecks :size="16" aria-hidden="true" />完成绘图
        </button>
        <button
          class="button button--secondary"
          type="button"
          :disabled="!canExport"
          :title="'矢量图片，适合放大打印和设计排版 · 下载 ' + downloadBase(filename, downloadTitle) + '.svg'"
          @click="emit('exportSvg', downloadBase(filename, downloadTitle))"
        >
          <LoaderCircle v-if="exportingType === 'svg'" class="spinning" :size="16" />
          <FileDown v-else :size="16" />
          导出 SVG
        </button>
        <button type="button" class="button button--secondary svg-name" :disabled="!canExport"
          aria-label="修改导出文件名" title="修改文件名并下载 SVG" aria-haspopup="dialog" @click="editDownloadName">
          <ChevronDown :size="14" />
        </button>
        <PngExportPreview ref="pngPanel" :image-payload="imagePayload" :diagram-title="diagramTitle" :embed-disabled="embedDisabled" v-model:filename="filename" :suggestion="downloadTitle" :svg="exportImage?.exportSvg ?? ''" :dimensions="exportImage?.dimensions ?? null"
          v-model:scale="pngScale" v-model:padding="pngPadding" :background-color="backgroundColor" :disabled="!canExport" />
        <button
          v-if="diagramCount > 1"
          class="button button--secondary batch-download"
          type="button"
          :disabled="!canExportAll"
          title="将全部图表导出为 PNG 并打包成 ZIP"
          @pointerenter="emit('prepareZip', 140)" @pointerleave="emit('prepareZip')"
          @pointerdown.left="emit('prepareZip', 16)" @pointercancel="emit('prepareZip')"
          @keydown.space="!$event.repeat && emit('prepareZip', 16)" @blur="emit('prepareZip')"
          @click="emit('prepareZip'); emit('exportZip')"
        >
          <LoaderCircle v-if="exportingType === 'zip'" class="spinning" :size="16" />
          <FileArchive v-else :size="16" />
          {{ exportingType === 'zip' ? `打包 ${batchProgress.current}/${batchProgress.total}` : '全部 ZIP' }}
        </button>
      </div>
    </header>

    <div class="settings-bar" :class="{ 'choosing-target': linking }" @focusin="stopFullscreenHeaderTimer" @focusout="startFullscreenHeaderTimer">
      <LinkTargets v-if="linking" :source="activeDiagramCode" :from="linking.id" :caption="nodeCaption(linking.id)"
        :nodes="searchableNodes" @choose="endLink" @cancel="endLink()" />
      <div class="select-control">
        <span title="更改整张图的配色和画风">主题</span>
        <StudioSelect v-model="theme" label="图表主题" compact palette :options="themeOptions" />
      </div>

      <div v-if="supportsNodes" class="select-control">
        <span>排版</span>
        <StudioSelect v-model="displayedLayout" compact :label="isMindmapDiagram ? '脑图布局' : '流程图排版'" :options="layoutChoices" />
      </div>

      <div class="select-control">
        <span title="设置预览和导出图片的背景，可选择透明">背景</span>
        <StudioSelect v-model="background" label="图片背景" compact :options="backgroundOptions" style="--choice-width: 92px" />
      </div>

      <button v-if="supportsNodes" type="button"
        class="reset-view-button" :aria-expanded="appearancePanelOpen" aria-controls="diagram-appearance-panel"
        @click="appearancePanelOpen = !appearancePanelOpen"
        title="调整文字大小、节点间距和排版方式"><SlidersHorizontal :size="14" />图片排版 {{ appearancePanelOpen ? '收起' : '设置' }}</button>

      <button type="button" class="reset-view-button delivery" aria-haspopup="dialog" :disabled="!canExport"
        aria-label="分享与交付" title="分享交互 HTML、导出 SOP 操作文档或 PowerPoint" @click="delivering = true">
        <FileOutput :size="15" />分享与交付
      </button>
      <div :class="isFlowchart ? 'view-controls' : 'other-controls'">
        <div v-if="supportsNodes" class="node-tools" role="group" aria-label="节点工具">
          <button type="button" class="reset-view-button node-actions"
            :disabled="!previewReady || (isMindmapDiagram && !selectedNodeIds.size)"
            :title="selectedNodeIds.size ? '操作选中的节点' : isMindmapDiagram ? '请先选中一个脑图节点' : '在画布上插入独立节点'"
            :aria-label="selectedNodeIds.size > 1 ? '节点操作（' + selectedNodeIds.size + '）' : nodeAction"
            aria-haspopup="menu" :aria-expanded="selectedMenuOpen" v-bind="menuCommand"
            @pointerdown="selectedMenuOpen && $event.preventDefault()" @click.prevent="openSelectedNodeMenu"
            @focusout="selectedMenuOpen && handleContextMenuFocusout($event)" @keydown.down.prevent="openSelectedNodeMenu"
            @keydown.esc="selectedMenuOpen && closeContextMenu(true)">
            {{ nodeAction }}
            <span v-if="selectedNodeIds.size > 1" class="node-count" aria-hidden="true">{{ selectedNodeIds.size }}</span>
            <ChevronDown v-else :size="14" aria-hidden="true" />
          </button>

          <button v-if="isFlowchart" ref="colorButton" type="button" class="reset-view-button color-toggle"
            :disabled="!previewReady || !!draftNode || !editableNodes.size" :aria-expanded="colorBarOpen"
            aria-controls="node-colors" title="修改流程图节点颜色，按住 Shift 点击可多选"
            @click="toggleColors" @keydown.esc.prevent="colorBarOpen && toggleColors()">
            <Palette :size="15" aria-hidden="true" />颜色<ChevronDown :size="13" aria-hidden="true" />
          </button>

          <button v-if="isMindmapDiagram" type="button" class="reset-view-button" :aria-expanded="outlineOpen" aria-controls="mindmap-outline" @click="outlineOpen = !outlineOpen">{{ outlineOpen ? '收起大纲' : '脑图大纲' }}</button>
        </div>

        <div class="select-control zoom-control">
          <span :class="{ 'locked-label': locked }">{{ locked ? '已锁定' : '预览缩放' }}</span>
          <StudioSelect :model-value="previewZoom" label="预览缩放" compact :options="zoomOptions" style="--choice-width: 98px"
            @update:model-value="zoomFromMenu" />
        </div>

        <button class="reset-view-button" type="button" aria-label="重新适应窗口" title="重置缩放和位置，查看整张图" @click="fitWholeChart">
          <Scan :size="15" aria-hidden="true" /><span v-if="isFlowchart">查看全图</span>
        </button>
        <button v-if="isFlowchart || previewZoom !== 'fit'" :class="{ 'reserve-space': previewZoom === 'fit' }" class="reset-view-button" type="button" aria-label="回到左上角"
          title="回到左上角，保持缩放比例" @click="resetPreviewPosition"><ArrowUpLeft :size="14" /></button>

        <div v-if="supportsNodes" class="node-search" role="search">
          <Search :size="14" aria-hidden="true" />
          <input v-model="nodeSearch" type="search" aria-label="查找节点" title="输入节点文字，按 Enter 定位下一处，Shift + Enter 返回上一处" :placeholder="foldedBranches.size ? '含折叠节点' : '查找节点'"
            @keydown="handleSearchKeydown" />
          <template v-if="nodeSearch.trim()">
            <span role="status">{{ !searchMatches.length ? '无匹配' : searchIndex < 0 ? '共 ' + searchMatches.length + ' 处' : (searchIndex + 1) + '/' + searchMatches.length }}</span>
            <button type="button" class="reset-view-button" :disabled="!searchMatches.length || isRendering" aria-label="上一个匹配节点" @click="locateSearchResult(-1)">↑</button>
            <button type="button" class="reset-view-button" :disabled="!searchMatches.length || isRendering" aria-label="下一个匹配节点" @click="locateSearchResult(1)">↓</button>
          </template>
        </div>

      </div>

      <span v-if="foldedBranches.size || localView || beforeSearch" class="fold-notice">
        <span>{{ localView ? '本机视图' : '共享视图' }}</span>
        <button v-if="beforeSearch" type="button" class="reset-view-button" :disabled="isRendering" @click="restoreFolds">恢复折叠</button>
        <button v-if="foldedBranches.size" type="button" class="reset-view-button" :disabled="isRendering" @click="emit('setView', fullCode)">展开全部</button>
        <button v-if="localView" type="button" class="reset-view-button share-folds" :disabled="!previewReady"
          title="将当前折叠状态写入文档，关联 WebDAV 的文档会随源码同步" @click="beforeSearch = undefined; emit('shareView')">保存为共享视图</button>
        <template v-if="foldedBranches.size">
          {{ diagramCount > 1 ? '导出范围' : 'PNG / SVG' }}
          <StudioSelect v-if="fullCode" v-model="exportScope" :options="exportOptions" label="脑图导出范围" compact />
          <button v-else type="button" class="reset-view-button" @click="exportScope = 'visible'">仅导出当前视图</button>
        </template>
      </span>
      <span v-if="exportError" class="theme-warning" role="status">{{ exportError }}</span>

      <span v-if="pngSizeError" class="theme-warning" role="status">{{ pngSizeError }}</span>

      <span v-if="showDarkBackgroundWarning" class="theme-warning">
        <AlertTriangle :size="14" />
        深色主题建议使用“跟随主题”背景
      </span>

    </div>

    <NodeColorBar v-if="colorBarOpen" id="node-colors" :ids="selectedIds" :source="activeDiagramCode"
      :caption="nodeCaption(selectedIds[0])" :current="selectedAppearance" :busy="!previewReady || !!draftNode"
      @apply="styleSelectedNodes" @custom="openNodeAppearance" @close="toggleColors" />
    <slot name="batch" />
    <!-- Keep undo history on close, but do not parse appearance options for a hidden panel. -->
    <KeepAlive>
      <DiagramAppearancePanel v-if="appearancePanelOpen && supportsNodes"
        id="diagram-appearance-panel" :source="activeDiagramCode" v-model="nodeSizing" :mindmap="isMindmapDiagram">
        <button v-if="isFlowchart" type="button" class="reset-view-button" :disabled="!previewReady || !!draftNode"
          aria-haspopup="dialog" @click="comparing = true">比较方向</button>
      </DiagramAppearancePanel>
    </KeepAlive>
    <DirectionPreview v-if="comparing" :source="activeDiagramCode" :theme="theme" :sizing="nodeSizing"
      :background="backgroundColor" :initial="displayedLayout" @apply="displayedLayout = $event" @close="comparing = false" />

    <span id="preview-scroll-help" class="visually-hidden">
      可使用滚动条、触控板双指或鼠标拖拽移动；触控板捏合或 Ctrl 加滚轮缩放；也可使用方向键和翻页键查看。<template v-if="supportsNodes">聚焦节点后可用 Tab 新建下级并编辑、Enter 新建同级，详细说明见页面顶部快捷键菜单。</template>
    </span>

    <div class="preview-body">
      <div v-if="hoverEdge" class="line-tools" :style="{left:hoverEdge.left+'px',top:hoverEdge.top+'px'}"
        @pointerenter="holdEdgeTools" @pointerleave="leaveEdge(); clearLinkPointer()" @pointerdown.stop>
        <button @click="runEdgeAction('edit')">文字</button>
        <button v-if="canInsertFlowchartStep(activeDiagramCode, hoverEdge.target.edge)" @click="runEdgeAction('insert')">＋ 插入步骤</button>
        <button @click="runEdgeAction('style')">样式</button>
      </div>
      <div v-if="sortMode" class="drawing-notice" role="status">
        <span class="drag-demo" aria-hidden="true">● ⇢</span>
        {{ nodeDrag?.targetNode ? '松开移到目标前方，需在同级内排序' : '拖动节点到同级节点前方 · 再点「退出排序模式」结束' }}
      </div>
      <CanvasMap v-if="svgMarkup" :stage="previewStage" :diagram="diagramElement" :svg="svgMarkup" />
      <div v-if="inlineEditingNode" ref="keyHint" id="inline-keys" class="node-keys inline-keys">
        <span v-if="inlineEditingNode.error" role="alert">{{ inlineEditingNode.error }}</span>
        <span v-else-if="inlineEditingNode.text?.jsonType === 'boolean'">输入是、否、true 或 false</span>
        <span v-else-if="inlineEditingNode.text?.jsonType === 'number'">输入数字</span>
        <span><kbd>Enter</kbd> 确认</span>
        <span v-if="!inlineEditingNode.text"><kbd>Shift + Enter</kbd> 换行</span>
        <span><kbd>Esc</kbd> 取消</span>
      </div>
      <MindmapOutline v-if="outlineOpen && isMindmapDiagram" id="mindmap-outline" :nodes="mindmapNodeOptions" :folded="foldedBranches" :selected-id="selectedNodeIds.size === 1 ? [...selectedNodeIds][0] : null"
        :disabled="isRendering || Boolean(errorMessage)" @locate="locateNode" @toggle="toggleOutlineBranch" @close="outlineOpen = false" />
    <div
      ref="previewStage"
      class="preview-stage"
      :class="{
        'is-transparent': backgroundColor === 'transparent',
        'is-pannable': Boolean(svgMarkup),
        'is-view-locked': locked,
        'is-dragging': isDraggingPreview,
        'is-edge-dragging': nodeDrag?.active && nodeDrag.mode === 'edge',
        'is-sort-dragging': nodeDrag?.active && nodeDrag.mode === 'sort',
        'is-connect-mode': connectionMode, 'is-linking': !!linking,
        'is-sort-mode': sortMode,
      }"
      :style="backgroundColor === 'transparent' ? undefined : { backgroundColor }"
      aria-label="图片预览画布"
      aria-describedby="preview-scroll-help"
      role="region"
      tabindex="0"
      @wheel="handlePreviewWheel"
      @pointerdown="handlePreviewPointerDown"
      @pointermove="handlePreviewPointerMove" @pointerleave="leaveEdge(); clearLinkPointer()" @scroll="hideEdgeTools"
      @pointerup="handlePreviewPointerUp"
      @pointercancel="handlePreviewPointerCancel"
      @lostpointercapture="handlePreviewPointerCancel"
      @click="handlePreviewClick"
      @dblclick="handlePreviewDoubleClick"
      @contextmenu="handlePreviewContextMenu"
      @keydown="handlePreviewKeydown"
      @scroll.passive="handlePreviewScroll"
    >
      <NodeQuickBar v-if="quickAnchor" :anchor="quickAnchor" :multiple="selectedIds.length > 1"
        :association="nodeLinks.has(selectedIds[0]) ? destination(selectedIds[0])?.title || '' : undefined"
        @link="openLink(selectedIds[0])"
        :mindmap="isMindmapDiagram" @child="createKeyboardNode(selectedIds[0], 'child')"
        @decision="insertAndFocus('diamond', '是否通过？', selectedIds[0], 'child', true)"
        @branch="branchFrom = selectedIds[0]"
        @connect="quickAnchor && startNodeDrag($event, quickAnchor, 'edge')" @mode="beginLink(selectedIds[0])"
        :shape="selectedShape" :tools="decision" @pair="makeDecisionPair" @follow="followBranch"
        @named="insertAndFocus('rectangle', '新节点', selectedIds[0], 'child', true, $event)"
        @convert="changeShape(selectedIds[0], 'diamond')"
        @menu="openSelectedNodeMenu" @appearance="openNodeAppearance" @colors="toggleColors" @dismiss="dismissQuickBar" />
      <div
        v-if="svgMarkup"
        class="diagram-viewport" :style="{ padding: lockPadding }"
        :class="{ 'is-fit': previewZoom === 'fit' }"
      >
        <div ref="diagramElement" class="diagram" :style="diagramStyle" v-html="svgMarkup" />
      </div>

      <textarea
        v-if="inlineEditingNode"
        ref="inlineNodeEditorInput"
        v-model="inlineEditingNode.label"
        class="inline-node-editor"
        :style="inlineNodeEditorStyle"
        :aria-label="inlineEditingNode.text ? '编辑图表文字' : '节点文字（内联编辑）'"
        aria-describedby="inline-keys" :aria-invalid="!!inlineEditingNode.error" @input="inlineEditingNode.error = ''"
        maxlength="5000"
        rows="1"
        @keydown="handleInlineNodeEditorKeydown"
        @blur="(!draftNode || documentHasFocus()) && saveInlineNodeLabel(false)"
        @pointerdown.stop
        @click.stop
        @dblclick.stop
      />

      <svg
        v-if="edgeDragLine"
        class="edge-drag-overlay"
        aria-hidden="true"
      >
        <defs>
          <marker
            id="edge-drag-arrow"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="4"
            orient="auto"
          >
            <path d="M0,0 L8,4 L0,8 z" />
          </marker>
        </defs>
        <line
          :x1="edgeDragLine.x1"
          :y1="edgeDragLine.y1"
          :x2="edgeDragLine.x2"
          :y2="edgeDragLine.y2"
          marker-end="url(#edge-drag-arrow)"
        />
      </svg>

      <div v-if="errorMessage && !svgMarkup && !isRendering" class="empty-state preview-error" role="status">
        <span class="empty-icon"><AlertTriangle :size="25" /></span>
        <h3>{{ diagramTitle }} 暂时无法预览</h3>
        <p>{{ issueHint || '请检查这张图的 Mermaid 源码。' }}</p>
        <button type="button" @pointerdown.stop @click.stop="emit('locateSource')">定位源码</button>
      </div>
      <BlankCanvas :ai-ready="aiReady" v-else-if="!svgMarkup && !isRendering" :fullscreen="isFullscreen"
        :canvas-only="canvasOnly" :suggest-title="suggestBlankTitle" @assistant="emit('assistant')" @start="startDiagram" />

      <div v-if="isRendering && !svgMarkup" class="loading-overlay" aria-live="polite">
        <span class="loading-icon"><LoaderCircle class="spinning" :size="22" /></span>
        <span>正在生成图表…</span>
      </div>

      <div v-if="errorMessage && svgMarkup" class="stale-preview-notice">
        <AlertTriangle :size="15" />
        当前源码有误，正在显示本图上次成功的预览
        <button type="button" @pointerdown.stop @click.stop="emit('locateSource')">定位源码</button>
      </div>
    </div>

    </div>

    <!-- Firefox opens a canvas menu on mouse-down. Let our pointer-down
         handler dismiss it so the matching mouse-up cannot close it. -->
    <div
      v-if="contextMenu"
      ref="contextMenuElement"
      id="diagram-menu"
      class="diagram-context-menu"
      :popover="menuPopover ? (selectedMenuOpen ? 'auto' : 'manual') : undefined"
      tabindex="-1"
      @beforetoggle="onMenuToggle"
      @contextmenu.prevent
      @keydown="handleContextMenuKeydown"
      @focusout="handleContextMenuFocusout"
    >
      <div role="menu" :focusgroup="nativeFocusGroup ? 'menu nomemory' : undefined" :aria-label="menuTitle">
        <p class="diagram-context-menu__title">
          {{ contextMenu.nodeIds.length > 1 ? '已选 ' + contextMenu.nodeIds.length + ' 个节点'
             : contextMenu.nodeId ? nodeCaption(contextMenu.nodeId)
             : !contextMenu.edge && !isMindmapDiagram ? '插入独立节点' : menuTitle }}
        </p>
        <template v-if="shapeMenu && contextMenu.nodeId">
          <DiagramMenuItem v-for="option in nodeShapeOptions" :key="option.value"
            :disabled="currentShape === option.value" @click="changeShape(contextMenu.nodeId, option.value)">
            <span class="node-shape-icon" :class="'node-shape-icon--' + option.value" />
            {{ option.label }}{{ currentShape === option.value ? '（当前）' : '' }}
          </DiagramMenuItem>
        </template>
        <template v-else-if="contextMenu.edge">
          <DiagramMenuItem v-if="canSplitEdge" :icon="ListPlus" @click="openInsertNodeEditor('rectangle')">在此插入步骤</DiagramMenuItem>
          <DiagramMenuItem v-else :icon="CodeXml" @click="locateContextEdge">定位连线源码</DiagramMenuItem>
          <DiagramMenuItem :icon="Palette" @click="openEdgePaint(contextMenu.edge)">连线外观</DiagramMenuItem>
          <DiagramMenuItem :icon="Pencil" @click="openEdgeLabelEditor()">编辑连接线文字</DiagramMenuItem>
          <DiagramMenuItem :icon="Trash2" danger @click="deleteContextEdge">删除这条连线</DiagramMenuItem>
          <p class="diagram-context-menu__hint">
            {{ nodeCaption(contextMenu.edge.fromNodeId) }} → {{ nodeCaption(contextMenu.edge.toNodeId) }}
            <template v-if="(contextMenu.edge.parallelCount ?? 1) > 1">
              · 第 {{ (contextMenu.edge.occurrence ?? 0) + 1 }}/{{ contextMenu.edge.parallelCount }} 条同向连线
            </template>
            · {{ canSplitEdge ? '插入和删除均可撤销' : '此连线请在源码中拆分' }}
          </p>
        </template>
        <template v-else-if="contextMenu.nodeIds.length > 1">
          <DiagramMenuItem v-if="!isMindmapDiagram" :icon="Palette" @click="openNodeAppearance">设置选中节点外观</DiagramMenuItem>
          <DiagramMenuItem v-if="isFlowchart" :icon="Sparkles" @click="editSelection">AI 修改选中内容</DiagramMenuItem>
          <DiagramMenuItem :icon="Trash2" danger :disabled="!canDeleteSelectedNodes" @click="deleteSelectedNodes"
            :title="canDeleteSelectedNodes ? undefined : '脑图根节点不能删除，请取消根节点选择'">
            删除选中节点（{{ contextMenu.nodeIds.length }}）
          </DiagramMenuItem>
          <p class="diagram-context-menu__hint">
            {{ !canDeleteSelectedNodes ? '选中集合包含脑图根节点，批量删除已禁用'
               : isMindmapDiagram ? '选中父节点时会连同整棵子树删除，删除后可撤销'
               : '节点及相关连线会一次删除，删除后可撤销' }}
          </p>
        </template>
        <template v-else>
          <template v-if="contextMenu.nodeId">
            <DiagramMenuItem :icon="StickyNote" @click="openNodeAnnotation">备注与链接</DiagramMenuItem>
            <DiagramMenuItem v-if="nodeLinks.has(contextMenu.nodeId) && destination(contextMenu.nodeId)" :icon="ArrowUpRight"
              @click="openLink(contextMenu.nodeId)">打开子流程</DiagramMenuItem>
            <DiagramMenuItem v-if="isFlowchart || isMindmapDiagram" :icon="Link2" @click="manageLink(contextMenu.nodeId)">
              {{ nodeLinks.has(contextMenu.nodeId) ? '管理文档关联' : '子流程与关联文档' }}
            </DiagramMenuItem>
            <DiagramMenuItem v-if="!isMindmapDiagram" :icon="Palette" @click="openNodeAppearance">设置节点外观</DiagramMenuItem>
            <DiagramMenuItem :icon="Pencil" @click="openNodeLabelEditor(contextMenu.nodeId)">编辑节点文字</DiagramMenuItem>
            <DiagramMenuItem v-if="isFlowchart" :icon="Sparkles" @click="editSelection">AI 修改选中内容</DiagramMenuItem>
            <template v-if="isFlowchart">
              <DiagramMenuItem :icon="RectangleHorizontal" :disabled="!currentShape" @click="showShapeMenu">更换形状</DiagramMenuItem>
              <DiagramMenuItem v-if="!currentShape" :icon="CodeXml" @click="locateShapeSource(contextMenu.nodeId)">需单一常用形状 · 定位源码</DiagramMenuItem>
            </template>
            <DiagramMenuItem :icon="Info" @click="openNodeInspector">查看节点信息</DiagramMenuItem>
            <hr aria-hidden="true" />
          </template>
          <template v-if="isMindmapDiagram && contextMenu.nodeId">
            <DiagramMenuItem :icon="contextFoldedCount ? ChevronRight : ChevronDown" :disabled="!canFoldContextNode" @click="toggleContextBranch">
              {{ contextFoldedCount ? '展开分支（' + contextFoldedCount + ' 个节点）' : '折叠下级分支' }}
            </DiagramMenuItem>
            <DiagramMenuItem :icon="ArrowUp" :disabled="!contextSibling(-1)" @click="shiftContextNode(-1)">分支上移</DiagramMenuItem>
            <DiagramMenuItem :icon="ArrowDown" :disabled="!contextSibling(1)" @click="shiftContextNode(1)">分支下移</DiagramMenuItem>
            <DiagramMenuItem :icon="ListPlus" @click="openInsertNodeEditor('rectangle')">新增子节点</DiagramMenuItem>
            <template v-if="contextMenu.nodeId !== 'node_0'">
              <DiagramMenuItem :icon="ListPlus" @click="openInsertNodeEditor('rectangle', 'sibling')">新增同级节点</DiagramMenuItem>
              <DiagramMenuItem :icon="MoveRight" :disabled="!canMoveContextMindmapNode" @click="openMoveNodeDialog"
                :title="canMoveContextMindmapNode ? '选择另一个节点作为新父节点' : '当前没有可移动到的其他父节点'">
                移动到其他父节点…
              </DiagramMenuItem>
            </template>
          </template>
          <template v-else-if="!isMindmapDiagram">
            <DiagramMenuItem v-if="!contextMenu.nodeId" :icon="ListPlus" @click="quickInsert">快速添加并命名</DiagramMenuItem>
            <DiagramMenuItem v-for="option in nodeShapeOptions" :key="option.value" @click="openInsertNodeEditor(option.value)">
              <span class="node-shape-icon" :class="'node-shape-icon--' + option.value" aria-hidden="true" />
              {{ contextMenu.nodeId ? '后接' : '插入' }}{{ option.label }}
            </DiagramMenuItem>
          </template>
          <template v-if="contextMenu.nodeId">
            <hr aria-hidden="true" />
            <DiagramMenuItem :icon="Trash2" danger :disabled="isMindmapDiagram && contextMenu.nodeId === 'node_0'"
              :title="isMindmapDiagram && contextMenu.nodeId === 'node_0' ? '脑图根节点不能删除' : undefined" @click="deleteContextNode">
              {{ isMindmapDiagram ? '删除节点及子树' : '删除节点及连线' }}
            </DiagramMenuItem>
            <p class="diagram-context-menu__hint">
              {{ !isMindmapDiagram ? '新节点会自动连接到当前节点'
                : contextMenu.nodeId === 'node_0' ? '根节点受保护，可继续新增子节点' : '结构变化会保留整棵子树，并可撤销' }}
            </p>
          </template>
          <p v-else class="diagram-context-menu__hint">
            {{ isMindmapDiagram ? '请先右键一个节点，再插入子节点' : '位置由 Mermaid 自动排版' }}
          </p>
        </template>
      </div>
    </div>

    <BranchDialog v-if="branchFrom" :source="activeDiagramCode" :from="branchFrom" :nodes="searchableNodes"
      :apply="addBranch" @close="branchFrom = undefined" />
    <DeliveryDialog v-if="delivering && canExport && exportImage" :diagram="activeDiagramIndex" :links="nodeLinks.size"
      :source="(exportScope === 'full' ? fullCode : activeDiagramCode) ?? activeDiagramCode"
      :svg="exportImage.exportSvg" :title="filename === downloadTitle ? deliveryTitle : downloadBase(filename, downloadTitle)" :background="backgroundColor"
      :embed-disabled="embedDisabled" :image-payload="imagePayload" @close="delivering = false" />
    <AiSelection v-if="selectionTask" :ids="selectionTask" :apply="applyFlowEdit" @close="selectionTask = undefined" />
    <DocumentLinkDialog v-if="editingLink" :node="editingLink" :diagram="activeDiagramIndex" :view="activeDiagramCode"
      :previous="nodeLinks.get(editingLink)" @saved="linked" @created="editingLink = ''; emit('openLink',$event,true)" @close="editingLink = ''" />
    <FlowRun v-if="running && preview" :diagram="activeDiagramIndex" :image="preview" :source="activeDiagramCode" :title="diagramTitle" @close="running = false" />
    <dialog v-if="reviewing" ref="finishPanel" class="node-edit-dialog" aria-label="绘图检查" aria-describedby="review-summary"
      @close="reviewClosed">
      <div class="flow-check-form">
        <div>
          <h3>{{ checks.length ? '有 ' + checks.length + ' 处值得检查' : '未发现明显的结构问题' }}</h3>
          <p id="review-summary">{{ editableNodes.size }} 个节点 · {{ checkedEdges }} 条连线　{{ checks.length
            ? '点击下方提示核对，也可直接导出当前版本。' : '请自行核对业务规则。' }}</p>
        </div>
        <div v-if="checks.length" class="check-list">
          <button v-for="(item, i) in checks" :key="i" type="button" :autofocus="i === 0" @click="visitIssue(item)">
            <AlertTriangle :size="16" aria-hidden="true" /><span>{{ item.message }}</span>
            <strong v-if="item.condition">{{ item.condition.label ? '修改条件' : '补充条件' }}</strong>
            <strong v-else>{{ item.connect ? '连接到…' : item.id ? '定位' : '返回画布' }}</strong>
          </button>
        </div>
        <FlowPaths v-else-if="paths.length" :paths="paths" @locate="visitIssue({ id: $event })" />
        <div class="edge-paint">
          <button class="button button--secondary" @click="finishPanel?.close()">继续编辑</button>
          <button type="button" class="button button--secondary" @click="startRun"><CirclePlay :size="15" />流程演练</button>
          <button type="button" class="button button--secondary" :disabled="!canExport" @click="finishPanel?.close(); delivering = true">分享与交付</button>
          <button class="button" :class="checks.length ? 'button--secondary' : 'button--primary'"
            :disabled="!canExport" @click="finishPanel?.close(); pngPanel?.open()"><FileDown :size="15" />预览并导出 PNG</button>
        </div>
      </div>
    </dialog>
    <dialog ref="paintDialog" class="node-edit-dialog" aria-label="连线外观" @close="paintTarget = undefined">
      <form v-if="paintTarget" class="node-edit-form" @submit.prevent="saveEdgePaint()">
        <h3>连线外观</h3>
        <template v-if="paintState">
          <div class="edge-types" role="group" aria-label="流程配色">
            <button v-for="route in routeStyles" :key="route.name" type="button" :style="{color:route.color}"
              :disabled="route.dashed && !originalOperator" @click="chooseRoute(route)">
              {{ route.name }}{{ route.dashed ? ' · 虚线' : '' }}
            </button>
          </div>
          <template v-if="originalOperator">
            <div class="edge-types" role="group" aria-label="线型">
              <button v-for="(name, i) in ['实线','虚线','粗线']" :key="name" type="button"
                :aria-pressed="lineType === i" @click="lineType = i">
                <svg width="34" height="10" aria-hidden="true"><path d="M1 5H33" stroke="currentColor"
                  :stroke-width="i === 2 ? 4 : 1.5" :stroke-dasharray="i === 1 ? '4 3' : undefined" /></svg>{{ name }}
              </button>
            </div>
            <div class="edge-types" role="group" aria-label="箭头">
              <button v-for="(name, i) in ['无箭头','单向','双向']" :key="name" type="button"
                :aria-pressed="arrowType === i" @click="arrowType = i">
                <span aria-hidden="true">{{ ['—','→','↔'][i] }}</span>{{ name }}
              </button>
            </div>
          </template>
          <p v-else>特殊连接符、加长线、内嵌标签或链式连线请在源码中调整线型。</p>
          <div class="edge-paint" @input="paintChanged = true">
            <label>线条颜色 <input v-model="paint.color" type="color"></label>
            <label>粗细 <input v-model.number="paint.width" type="range" min="1" max="6"> {{ paint.width }} px</label>
          </div>
          <div :style="{ borderTop: paint.width + (lineType === 1 ? 'px dashed ' : 'px solid ') + paint.color }" />
          <p>仅切换线型或箭头时保留原配色和宽度。恢复原样只移除工坊的颜色与粗细。</p>
        </template>
        <p v-else>无法唯一定位连线或确认样式顺序。请在源码中编辑分组、带 ID 的连线或自定义规则。</p>
        <div class="edge-paint">
          <button v-if="paintState?.managed" type="button" class="button button--secondary" @click="saveEdgePaint(true)">恢复原样</button>
          <button type="button" class="button button--secondary" @click="paintDialog?.close()">取消</button>
          <button v-if="paintState" class="button button--primary" type="submit">应用外观</button>
        </div>
      </form>
    </dialog>
    <EdgeLabelDialog ref="edgeLabelDialog" :source="activeDiagramCode" @apply="(edge, label) => emit('editEdgeLabel', edge, label)" />
    <NodeAnnotationDialog v-if="note" :target="note" :source="activeDiagramCode"
      @apply="(id, value) => emit('annotateNode', id, value)" @close="note = undefined; schedulePendingNodeFocusRestore()" />
    <NodeAppearanceDialog v-if="appearance" :target="appearance" :source="activeDiagramCode"
      @apply="styleSelectedNodes" @close="appearance = undefined; schedulePendingNodeFocusRestore()" />

    <dialog
      ref="nodeEditorDialog"
      class="node-edit-dialog"
      :class="{ 'delete-confirm-dialog': editingNode?.mode === 'delete' }"
      aria-labelledby="node-edit-title"
      @close="handleNodeEditorClose"
    >
      <form v-if="editingNode" class="node-edit-form" @submit.prevent="submitNodeDialog">
        <div v-if="editingNode.mode === 'delete'">
          <h3 id="node-edit-title">确认删除节点？</h3>
          <p>将删除“{{ editingNode.label.replace(/\s+/g, ' ') }}”{{ editingNode.suffix }}。可通过顶部的「撤销」恢复。</p>
        </div>
        <template v-else-if="editingNode.mode === 'move'">
          <div>
            <h3 id="node-edit-title">移动节点及子树</h3>
            <p>选择新的父节点。当前节点和全部分支将一起移动。</p>
          </div>
          <div class="node-edit-field">
            <span>新的父节点</span>
            <StudioSelect v-model="editingNode.targetIndex" label="新的父节点" :options="parentOptions" />
          </div>
        </template>
        <template v-else>
          <div>
            <h3 id="node-edit-title">
              {{
                editingNode.mode === 'insert' ? (editingNode.edge ? '在此插入步骤' : '插入新节点') : '查看节点信息'
              }}
            </h3>
            <p v-if="editingNode.mode === 'insert' && editingNode.edge">
              {{ nodeCaption(editingNode.edge.fromNodeId) }} → 新步骤 → {{ nodeCaption(editingNode.edge.toNodeId) }}
              <br />原条件保留在前半段，两段沿用原连线样式。
            </p>
            <p v-else-if="editingNode.mode === 'insert'">
              {{
                isMindmapDiagram
                  ? editingNode.relation === 'sibling'
                    ? `在「${nodeCaption(editingNode.afterNodeId)}」后新增同级节点`
                    : `在「${nodeCaption(editingNode.afterNodeId)}」下新增子节点`
                  : editingNode.afterNodeId
                    ? `连接到「${nodeCaption(editingNode.afterNodeId)}」之后`
                    : '将作为独立节点插入'
              }}
              · 位置由 Mermaid 自动排版
            </p>
            <p v-else>
              {{ isMindmapDiagram ? '脑图节点' : '节点 ' + editingNode.nodeId }} · 点击「编辑此节点」可在画布上修改文字。
            </p>
          </div>
          <textarea
            ref="nodeEditorInput"
            v-model="editingNode.label"
            :readonly="editingNode.mode === 'view'"
            :aria-describedby="editingNode.mode === 'insert' ? 'insert-keys' : undefined"
            :aria-label="editingNode.mode === 'insert' && editingNode.edge ? '步骤名称' : '节点文字'"
            :placeholder="editingNode.mode === 'insert' && editingNode.edge ? '输入步骤名称，按 Enter 插入' : ''"
            maxlength="5000"
            rows="5"
            @keydown="handleNodeDialogShortcut"
          />
          <div v-if="editingNode.mode === 'insert'" id="insert-keys" class="node-keys insert-keys">
            <span><kbd>{{ editingNode.edge ? 'Enter' : insertShortcut }}</kbd> 插入</span>
            <span><kbd>{{ editingNode.edge ? 'Shift + Enter' : 'Enter' }}</kbd> 换行</span>
            <span><kbd>Esc</kbd> 取消</span>
          </div>
          <div v-if="editingNode.mode === 'insert' && isMindmapDiagram" class="node-edit-field">
            <span>节点形状</span>
            <StudioSelect v-model="editingNode.shape" label="脑图节点形状" :options="mindmapShapeOptions" />
          </div>
        </template>
        <div class="node-edit-actions">
          <button class="button button--secondary" type="button" @click="closeNodeEditor">
            {{ editingNode.mode === 'view' ? '关闭' : '取消' }}
          </button>
          <button v-if="editingNode.mode === 'view'" class="button button--primary" type="button" @click="switchNodeInspectorToEdit">
            编辑此节点
          </button>
          <button v-else-if="editingNode.mode === 'delete'" class="button button--danger" type="submit">
            <Trash2 :size="15" aria-hidden="true" /> 确认删除
          </button>
          <button v-else-if="editingNode.mode === 'move'" class="button button--primary" type="submit"
            :disabled="editingNode.targetIndex === null || !moveTargetOptions.length">
            <MoveRight :size="15" aria-hidden="true" /> 移动并重绘
          </button>
          <button v-else class="button button--primary" type="submit" :disabled="!editingNode.label.trim()">
            {{ editingNode.edge ? '插入步骤' : !isMindmapDiagram ? '插入并重绘' : editingNode.relation === 'sibling' ? '插入同级节点并重绘' : '插入子节点并重绘' }}
          </button>
        </div>
      </form>
    </dialog>

    <dialog v-if="naming" ref="nameDialog" @close="nameClosed" class="export-title" aria-label="修改导出文件名" @keydown.stop>
      <form @submit.prevent="exportNamedSvg">
        <h3>导出 SVG</h3>
        <ExportNameField v-model="svgName" :suggestion="downloadTitle" extension="svg" />
        <label><input v-model="includeSource" type="checkbox" :disabled="embedDisabled"> 包含可编辑源码</label>
        <p v-if="embedDisabled">仅完整脑图可包含源码，请先确认折叠范围。</p>
        <p v-else-if="includeSource">仅包含当前图「{{ diagramTitle }}」的标题、源码和出图设置。源码、手写注释及折叠内容会公开。工坊备注和资料链接会移除，第三方处理可能丢失源码包。</p>
        <p v-else>本次打开的这张图会沿用此名称导出 PNG 和 SVG，文档名保持不变。</p>
        <footer>
          <button type="button" class="button button--secondary" @click="nameDialog?.close()">取消</button>
          <button type="submit" class="button button--primary" :disabled="!canExport"><FileDown :size="15" />下载 SVG</button>
        </footer>
      </form>
    </dialog>
    <slot />
  </section>
</template>

<style scoped>
.node-keys {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px 15px; color: var(--text-secondary);
  font-size: 12px; line-height: 18px;
}
.node-keys span { display: inline-flex; align-items: center; gap: 5px; }
.node-keys kbd {
  padding: 0 5px; font: 600 11px/17px var(--font-sans); background: var(--surface-soft);
  color: var(--text-primary); border: var(--line-strong); border-bottom-width: 2px; border-radius: 5px;
}
.insert-keys { margin-top: -6px; }
.inline-keys {
  position: absolute; z-index: 5; inset: auto 0 8px; margin-inline: auto; max-width: calc(100% - 24px);
  width: max-content; padding: 6px 11px; pointer-events: none; background: var(--surface);
  border: var(--line); border-radius: 10px; box-shadow: 0 3px 14px #303e7219;
}
.preview-body { position: relative; display: flex; flex: 1 1 auto; min-width: 0; min-height: 0; }
.preview-body > .preview-stage { min-width: 0; }

.preview-panel:is(:fullscreen, .is-fallback-fullscreen) {
  width: 100vw; height: 100dvh; border: 0; border-radius: 0; background: var(--surface);
  box-shadow: none;
}
.preview-panel.is-fallback-fullscreen { position: fixed; inset: 0; z-index: 1000; }

.preview-panel:fullscreen::backdrop { background: #eef0f6; }

.preview-panel:is(:fullscreen, .is-fallback-fullscreen) .preview-header {
  padding-inline: 22px; transition: opacity 180ms ease;
}

.preview-panel.is-fullscreen-header-hidden :is(.preview-header, .settings-bar) {
  position: absolute; inset-inline: 0; opacity: 0;
}

.preview-panel.is-fullscreen-header-hidden .preview-header { inset: 0 0 auto; z-index: 5; height: 48px; }

.preview-panel.is-fullscreen-header-hidden .settings-bar { top: 48px; z-index: 4; pointer-events: none; }

.preview-panel.is-fullscreen-header-hidden .preview-header:hover { opacity: 1; }
.fold-notice {
  --choice-width: 196px; display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px;
  font-size: 11px; color: var(--text-secondary);
}
.fold-notice .share-folds { color: var(--primary-strong); }
.fold-notice > span { color: var(--primary-strong); font-weight: 600; }

/* Reserve the same space before, during and after Tab, so the controls
   cannot wrap to a different row as selection is cleared and restored. */
.node-tools .node-actions { min-inline-size: 84px; }
.color-toggle svg:first-child { color: var(--primary-strong); }
.color-toggle[aria-expanded=true] svg:last-child { rotate: 180deg; }
.node-actions:disabled, .color-toggle:disabled { opacity: .55; cursor: default; }
.node-count {
  min-inline-size: 18px; padding-inline: 2px; border-radius: 5px; font-size: 10px; line-height: 18px;
  background: #ebeaff; color: var(--primary-strong);
}
.node-search > svg { position: absolute; left: 9px; color: var(--text-muted); pointer-events: none; }
.node-search { position: relative; display: inline-flex; align-items: center; gap: 5px; flex: none; font-size: 11px; }
.node-search input {
  width: 130px; height: 30px; padding: 0 8px 0 28px; border: var(--line); border-radius: 7px;
  font: 12px var(--font-sans);
}

.preview-header { min-height: 48px; gap: 8px; padding: 5px 10px; white-space: nowrap; }
.preview-header .panel-title-wrap { flex: none; gap: 7px; }
.export-actions > :is(.button, .diagram-kind-label) { flex: none; white-space: nowrap; }

@container (width < 800px) {
  .preview-header:has(.batch-download) .panel-icon { display: none; }
  .preview-header:has(.batch-download) .finish svg { display: none; }
  .export-actions > :is(.button, .diagram-kind-label) { padding-inline: 5px; gap: 4px; font-size: 12px; }
  .select-control, .reset-view-button { white-space: nowrap; }
  .node-search input { width: 110px; }
}

@container (width < 720px) {
  .preview-header .export-actions { gap: 3px; }
}

.preview-header .export-actions > .svg-name {
  margin-left: -5px; padding: 0 3px; border-radius: 5px; color: var(--text-muted);
}
.export-title { width: min(410px, 90vw); padding: 22px; color: var(--text-secondary); font: 13px/1.6 var(--font-sans); }
.export-title h3 { margin: 0 0 16px; font-size: 17px; color: var(--text-primary); }
.export-title p { margin: 8px 0 20px; color: var(--text-muted); font-size: 12px; }
.export-title footer { display: flex; justify-content: flex-end; gap: 8px; }
.export-actions {
  display: flex; gap: 6px; align-items: center; min-width: 0; overflow-x: auto; margin-left: auto;
  scrollbar-width: none;
}
.button:hover:enabled { transform: translateY(-1px); }
.button:active:enabled { transform: translateY(0); }
.export-actions .button--secondary:not([aria-pressed=true], :hover:enabled) {
  border-color: transparent; background: transparent;
}
.export-actions .button--secondary:not([aria-pressed=true]) { box-shadow: none; }
.button--danger {
  color: #fff; border-color: #c23d55; background: #c94b61; box-shadow: 0 5px 13px rgb(201 75 97 / 20%);
}
.button--danger:is(:hover, :focus-visible):enabled {
  border-color: #ae324a; background: #b83d55; box-shadow: 0 7px 16px rgb(184 61 85 / 24%);
}

/* Keep the stage and its targets stationary while the connection controls are open. */
.preview-panel .settings-bar.choosing-target, .preview-panel:is(:fullscreen, .is-fallback-fullscreen) .settings-bar.choosing-target {
  position: relative; z-index: 9; overflow: visible;
}
.choosing-target > :not(.link-targets) { visibility: hidden; }

.settings-bar {
  display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; flex: none; padding: 7px 10px;
  border-bottom: var(--line); background: var(--surface-soft);
}

.preview-panel:is(:fullscreen, .is-fallback-fullscreen) .settings-bar {
  flex: 0 0 44px; flex-wrap: nowrap; padding: 6px 22px; overflow: auto hidden;
  overscroll-behavior-inline: contain; white-space: nowrap; scrollbar-width: thin;
}

.preview-panel:is(:fullscreen, .is-fallback-fullscreen) .settings-bar > * { flex: none; width: auto; }
.select-control {
  position: relative; display: inline-flex; align-items: center; gap: 6px; flex: none;
  color: var(--text-faint); font-size: 11.5px; font-weight: 600;
}

.reset-view-button {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 30px; flex: none;
  padding: 0 9px; border: var(--line); border-radius: 7px; color: var(--text-secondary);
  background: var(--surface); font: 500 12px/1 var(--font-sans); cursor: pointer;
}
.reset-view-button:is(:enabled:hover, [aria-expanded=true]) {
  color: var(--primary-strong); background: #eef0ff; border-color: #c4c5fd;
}
.settings-bar .delivery { color: var(--primary-strong); background: #f0f0ff; border-color: #d9dcff; }
.settings-bar > [aria-controls="diagram-appearance-panel"] { margin-inline-end: auto; }
.node-tools { display: inline-flex; align-items: center; gap: 2px; flex: none; }
.node-tools .reset-view-button:not(:hover, [aria-expanded=true]) { border-color: transparent; background: transparent; }
.output-size, .theme-warning { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; }
.preview-identity { display: flex; align-items: center; gap: 12px; }
.output-size { font-variant-numeric: tabular-nums; color: var(--text-muted); font-weight: 500; white-space: nowrap; }
.output-size.selection-hint { color: var(--primary-strong); }
.other-controls { display: contents; }
.view-controls { display: flex; align-items: center; gap: 6px; flex: none; }
.reserve-space { visibility: hidden; }
.view-controls .node-search { width: 208px; }
.view-controls .node-search input { flex: 1; min-width: 0; }
.view-controls .node-search button { padding-inline: 5px; }
.view-controls .node-search span { white-space: nowrap; }

@container (width < 1300px) {
  .view-controls .zoom-control > span:not(.locked-label) { display: none; }
  .view-controls:has(.locked-label) .node-search { width: 143px; }
  .view-controls .node-search { width: 184px; }
}

@container (1160px <= width < 1390px) {
  .view-controls { flex: 1 0 460px; min-width: 0; gap: 4px; }
  .view-controls .node-search, .view-controls:has(.locked-label) .node-search { flex: 1; min-width: 112px; }
  .view-controls [aria-label="重新适应窗口"] span { display: none; }
  .view-controls .zoom-control > span:not(.locked-label) { display: none; }
  .settings-bar { column-gap: 4px; }
}
@container (width < 1160px) {
  .view-controls { flex: 1 0 100%; }
  .view-controls .node-search { margin-left: auto; width: 202px; }
  .preview-identity { flex-direction: column; align-items: flex-start; gap: 1px; }
  .preview-identity .panel-title { line-height: 19px; }
  .output-size { font-size: 10.5px; line-height: 14px; }
  .output-size svg, .selection-hint span:first-child { display: none; }
}

@container (width < 1010px) {
  .preview-header .export-actions > :is(.sort-mode-button, .connection-mode-button, .button--fullscreen) {
    font-size: 0; gap: 0; width: 32px; padding: 0;
  }
}

@container (770px <= width < 1010px) {
  .preview-header .export-actions:not(:has(.batch-download)) > :is(.sort-mode-button, .connection-mode-button) {
    font-size: 12px; gap: 4px; width: auto; padding-inline: 5px;
  }
}

@container (width < 750px) {
  .settings-bar { column-gap: 6px; }
  .node-search input { width: 100px; }
  .view-controls .node-search { flex: 0 1 202px; min-width: 128px; }
  .view-controls { gap: 4px; }
}

.theme-warning { font-weight: 650; gap: 5px; width: 100%; color: #9a4f08; }
.reset-view-button:hover:not(:disabled), .reset-view-button:focus-visible {
  color: var(--primary-strong); border-color: #bbb6f6; background: #f8f7ff;
}

.preview-panel:has(dialog[open]) .node-quick { display: none; }
.preview-stage.is-view-locked { overflow-anchor: none; }

.preview-stage {
  position: relative; flex: 1 1 auto; min-height: 0; scroll-padding: 12px;
  scrollbar-gutter: stable both-edges; background: #ffffff;
}
.preview-stage.is-pannable .diagram-viewport { cursor: grab; }
.preview-stage.is-sort-mode .diagram :deep(g.is-node-editable) { cursor: grab; }
.preview-stage:is(.is-dragging, .is-sort-dragging), .preview-stage:is(.is-dragging, .is-sort-dragging) .diagram-viewport, .preview-stage.is-sort-dragging .diagram :deep(g.is-node-editable) {
  cursor: grabbing; user-select: none;
}
.preview-stage.is-edge-dragging, .preview-stage.is-edge-dragging .diagram-viewport, .preview-stage.is-edge-dragging .diagram :deep(g.is-node-editable) {
  cursor: crosshair; user-select: none;
}
.preview-stage.is-transparent { --grid-color: #e9eaf0; }

.diagram-viewport {
  display: flex; align-items: center; justify-content: center; width: max-content; min-width: 100%;
  min-height: 100%; padding: 32px;
}
.diagram-viewport.is-fit { width: 100%; height: 100%; min-width: 0; padding: clamp(6px, 1vh, 12px); }
.diagram { flex: none; }
.diagram-viewport.is-fit .diagram { width: 100%; height: 100%; min-width: 0; min-height: 0; }
.diagram-viewport.is-fit .diagram :deep(> svg) { height: var(--fit-height, 100%) !important; }
.diagram :deep(> svg) {
  display: block; width: 100% !important; height: 100% !important; max-width: none !important;
  max-height: none !important;
}
.diagram :deep(g.is-node-editable) { cursor: pointer; user-select: none; }
.diagram :deep(g.is-node-editable text) { user-select: none; }
.preview-stage.is-connect-mode .diagram :deep(g.is-node-editable) { cursor: crosshair; }
.connection-mode-button[aria-pressed='true'], .sort-mode-button[aria-pressed='true'] {
  color: var(--primary-strong); border-color: #aaa5ef; background: #f1f0ff;
  box-shadow: inset 0 0 0 1px rgb(99 102 241 / 12%);
}
.diagram-kind-label {
  display: inline-flex; align-items: center; gap: 7px; min-height: 36px; padding: 0 10px; color: #277ea0;
  border: 1px solid #c6e8f1; border-radius: 9px; background: #effafd; font-size: 12px; font-weight: 700;
  white-space: nowrap;
}
.diagram :deep(g.is-edge-drop-target) { filter: drop-shadow(0 0 0.45rem rgb(99 102 241 / 72%)); }
.diagram :deep(g.is-sort-drop-target) {
  filter: drop-shadow(0 0 0.2rem #fff) drop-shadow(0 0 0.55rem rgb(14 165 233 / 88%));
}
.diagram :deep(g.is-sort-drop-target :is(rect, polygon, circle, ellipse, path)) {
  stroke: #0284c7 !important; stroke-width: 4px !important;
}
.diagram :deep(g.is-node-editable:focus-visible) { outline: 3px solid rgb(99 102 241 / 58%); outline-offset: 4px; }
.diagram :deep(.is-branch-folded) { outline: 1px dashed #6366f1; outline-offset: 4px; }

/* Highlight without overriding the node's border color and width. */
.diagram :deep(g.is-node-selected) {
  filter: drop-shadow(0 0 2px #fff) drop-shadow(0 0 7px rgb(67 56 202 / 75%));
  outline: 2px solid #6464ef; outline-offset: 4px;
}
.diagram :deep(g.is-inline-editing :is(text, foreignObject)) { visibility: hidden; }
.inline-node-editor {
  position: absolute; z-index: 4; box-sizing: border-box; margin: 0; padding: 11px 14px; resize: none;
  overflow: auto; color: var(--text-primary); border: 2px solid #6366f1; border-radius: 7px;
  outline: none; background: #fff;
  box-shadow: 0 5px 18px rgb(56 55 160 / 22%), 0 0 0 3px rgb(99 102 241 / 12%);
  font: 600 15px/22px var(--font-sans); text-align: center;
}
.diagram :deep(g[id*="-entity-"] text) { cursor: text; }
.inline-node-editor:focus { border-color: #4f46e5; }
.inline-node-editor[aria-invalid=true] { border-color: #be3148; }
.inline-keys [role=alert] { color: #be3148; }
.diagram :deep(text[data-json-value]) { cursor: text; }
.diagram :deep(path.edge-hit-area) {
  fill: none; stroke: transparent; stroke-width: 20px; stroke-linecap: round;
  vector-effect: non-scaling-stroke; pointer-events: stroke; cursor: context-menu; outline: none;
}
.diagram :deep(path.edge-hit-area:is(:hover, :focus-visible, .is-editing-edge)) { stroke: rgb(99 102 241 / 22%); }
.edge-drag-overlay {
  position: fixed; inset: 0; z-index: 1100; width: 100vw; height: 100vh; overflow: visible;
  pointer-events: none;
}
.edge-drag-overlay line { stroke: #6366f1; stroke-width: 2; stroke-dasharray: 7 5; }
.edge-drag-overlay path { fill: #6366f1; }

.diagram-context-menu {
  position: fixed; z-index: 1200; inset: auto; margin: 0; width: 224px; max-height: calc(100dvh - 16px);
  padding: 6px; overflow-y: auto; color: var(--text-primary); border: var(--line-strong);
  border-radius: 11px; background: rgb(255 255 255 / 98%); box-shadow: 0 12px 32px rgb(25 31 58 / 15%);
  backdrop-filter: blur(10px);
}
.diagram-context-menu__title, .diagram-context-menu__hint {
  margin: 0; padding: 6px 9px; color: var(--text-faint); font-size: 11px; font-weight: 650;
}
.diagram-context-menu__title {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-primary);
  font-size: 12px;
}
.diagram-context-menu__hint {
  margin-top: 4px; background: var(--surface-soft); border-radius: 7px; line-height: 1.55;
  padding-top: 7px; font-weight: 500;
}
.diagram-context-menu hr { border: 0; height: 1px; margin: 5px 4px; background: var(--border); }
.diagram-context-menu__item {
  display: grid; grid-template-columns: 20px 1fr; align-items: center; gap: 8px; width: 100%;
  min-height: 34px; padding: 6px 9px; color: var(--text-secondary); border: 0; border-radius: 7px;
  outline: none; background: transparent; font: 500 13px/1.2 var(--font-sans); text-align: left;
  cursor: pointer;
}
.diagram-context-menu__item:enabled:is(:hover, :focus-visible) { color: var(--primary-strong); background: #f2f1ff; }
.diagram-context-menu__item--danger { color: #b2384f; }
.diagram-context-menu__item--danger:enabled:is(:hover, :focus-visible) { color: #9b243c; background: #fff0f2; }
.diagram-context-menu__item:disabled { color: var(--text-faint); opacity: 0.55; cursor: not-allowed; }
.node-shape-icon { display: block; width: 15px; height: 12px; justify-self: center; border: 1.5px solid currentColor; }
.node-shape-icon--rounded { border-radius: 5px; }
.node-shape-icon--diamond { width: 11px; height: 11px; transform: rotate(45deg); }
.node-shape-icon--circle { width: 13px; height: 13px; border-radius: 50%; }
.edge-types { display: flex; gap: 6px; }
.edge-types button {
  display: flex; flex: 1; gap: 8px; align-items: center; justify-content: center; padding: 8px;
  border-radius: 8px; background: #f5f7fb; border: 1px solid transparent; color: #43516c;
  cursor: pointer;
}
.edge-types button[aria-pressed=true] { color: #5046e5; background: #eef0ff; border-color: #b8b6fc; }
.edge-paint, .edge-paint label { display: flex; align-items: center; gap: 10px; }
.edge-paint { justify-content: space-between; }

.node-edit-dialog {
  width: min(520px, calc(100vw - 32px)); padding: 0; color: var(--text-primary);
  border: var(--line-strong); border-radius: 14px; background: var(--surface);
  box-shadow: 0 24px 70px rgb(25 31 58 / 28%);
}
:is(.node-edit-form, .flow-check-form) { display: grid; gap: 16px; padding: 20px; }
:is(.node-edit-form, .flow-check-form) h3, :is(.node-edit-form, .flow-check-form) p { margin: 0; }
:is(.node-edit-form, .flow-check-form) h3 { font-size: 18px; }
:is(.node-edit-form, .flow-check-form) p {
  line-height: 1.65; overflow-wrap: anywhere; margin-top: 7px; color: var(--text-faint); font-size: 12px;
}
.node-edit-form textarea {
  width: 100%; color: var(--text-primary); border: var(--line-strong); border-radius: 9px; outline: none;
  background: var(--surface-soft); font: 500 13px var(--font-sans); min-height: 118px;
  padding: 11px 12px; line-height: 1.55; resize: vertical;
}
.node-edit-form textarea:focus { border-color: #8b87ed; box-shadow: 0 0 0 3px rgb(99 102 241 / 12%); }
.node-edit-form textarea:read-only { cursor: default; background: #f6f6fa; }
.node-edit-field { display: grid; gap: 7px; color: var(--text-secondary); font-size: 12px; font-weight: 700; }
.node-edit-actions { display: flex; justify-content: flex-end; gap: 8px; }
.empty-state {
  position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center;
  justify-content: center; padding: 30px; text-align: center;
}
.empty-icon, .loading-icon {
  display: grid; place-items: center; width: 54px; height: 54px; margin-bottom: 14px;
  color: var(--primary); border: 1px solid #dedbff; border-radius: 16px; background: #f5f4ff;
  box-shadow: 0 8px 22px rgb(88 84 210 / 9%);
}
.empty-state h3 { margin: 0 0 7px; color: var(--text-secondary); font-size: 15px; }
.empty-state p { margin: 0; color: var(--text-faint); font-size: 12.5px; }
.preview-error .empty-icon { color: #b94a37; background: #fff5f0; border-color: #fed8cd; box-shadow: none; }
.preview-error h3 { max-width: 90%; overflow-wrap: anywhere; }
.preview-error button, .stale-preview-notice button {
  color: var(--primary-strong); background: var(--surface); border: var(--line-strong);
  border-radius: 7px; padding: 6px 10px; font: inherit; font-size: 12px; font-weight: 600;
  cursor: pointer;
}
.preview-error button { margin-top: 14px; }
.stale-preview-notice button { padding: 0; border: 0; background: none; }

.loading-overlay {
  position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center;
  justify-content: center; color: var(--text-secondary); background: rgb(250 250 253 / 78%);
  backdrop-filter: blur(2px); font-size: 12.5px; font-weight: 600;
}
.stale-preview-notice {
  position: sticky; bottom: 14px; z-index: 3; display: flex; align-items: center; gap: 7px;
  width: max-content; max-width: calc(100% - 28px); margin: 0 auto 14px; padding: 8px 11px;
  color: #963348; border: 1px solid #efbec7; border-radius: 9px; background: rgb(255 246 247 / 94%);
  box-shadow: 0 5px 16px rgb(97 30 44 / 10%); font-size: 11.5px; font-weight: 600;
}
.diagram :deep(.node-labels ~ .links path) { pointer-events: none; }
.diagram :deep(.is-edge-label-editable) { cursor: text; pointer-events: all; }
.diagram :deep(.is-edge-label-editable:hover) { filter: brightness(.88); }
.line-tools {
  position: fixed; z-index: 7; display: flex; padding: 3px; background: white; border-radius: 9px;
  box-shadow: 0 2px 12px #29336530; border: 1px solid #dce1f0;
}
.line-tools button {
  border: none; padding: 5px 7px; font-size: 12px; border-radius: 6px; background: white; color: #4848be;
  cursor: pointer;
}
.line-tools button:hover { background: #eef0ff; }
.drawing-notice {
  position: absolute; z-index: 6; top: 8px; left: 50%; transform: translateX(-50%); color: white;
  padding: 6px 12px; border-radius: 14px; font-size: 12px; background: #4846c6; pointer-events: none;
}
.is-linking .diagram :deep(g.is-node-editable:not(.is-node-selected)) {
  outline: 2px dashed #6366f1; cursor: crosshair;
}
.is-linking .edge-drag-overlay line { stroke-dasharray: 6 4; }
.drag-demo { display: inline-block; margin-right: 10px; }

@media (prefers-reduced-motion:no-preference) {
  .drag-demo { animation: show-drag 1.4s ease-in-out 3; }
}

@keyframes show-drag {
  50% { transform: translateX(9px); }
}

.button.rehearse { color: #047857; background: #eaf9f3; border-color: #d7f3e8; }
.button.rehearse:hover:enabled { background: #d6f5e6; border-color: #a2e5c9; }
.button.finish { color: #4338ca; background: #eef2ff; border-color: #e0e7ff; }
.button.finish:is(:hover, :focus-visible):enabled { background: #e0e7ff; border-color: #c7d2fe; }
.check-list { display: grid; gap: 6px; max-height: 40vh; overflow: auto; }
.check-list button {
  display: grid; grid-template-columns: 16px 1fr auto; align-items: center; gap: 10px; padding: 12px;
  background: #f6f7fc; color: #344361; border: 1px solid transparent; border-radius: 9px;
  text-align: left; overflow-wrap: anywhere; cursor: pointer; line-height: 1.6; font-size: 13px;
}
.check-list button:is(:hover, :focus-visible) { background: #eef2ff; border-color: #c7d2fe; outline-offset: -2px; }
.check-list svg { color: #b45309; }
.check-list strong { padding: 6px 10px; border-radius: 7px; background: #e8ebff; color: var(--primary-strong); }
.check-list button:is(:only-child, :hover, :focus-visible) strong { background: var(--primary-strong); color: white; }
</style>
