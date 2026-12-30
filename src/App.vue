<script setup lang="ts">
import { lazyDialog } from './composables/useLazyDialog'
import { encodeImageDocument } from './utils/editableImage'
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue'
import { BookOpen, FolderGit2, Redo2, Settings, Undo2, Workflow } from '@lucide/vue'
import MermaidEditor from './components/MermaidEditor.vue'
import type { DiagramExample } from './types/diagram'
import ShortcutHelp from './components/ShortcutHelp.vue'
import { diagnoseDiagram, matchingRecovery } from './utils/diagramIssue'
import { persistMindmapEdit } from './utils/mindmapView'
import { useCanvasNotice } from './composables/useCanvasNotice'
import { useSubflows } from './composables/useSubflows'
import { useWorkDocuments, workDocumentsKey } from './composables/useWorkDocuments'
import { pastedImage } from './utils/imagePaste'
import { aiToolsKey } from './composables/useAiGeneration'
import { useDavSync } from './composables/useDavSync'
import { useDavConfig } from './composables/useDavConfig'
import WorkDocumentBar from './components/WorkDocumentBar.vue'
import type { SettingsEntry, SettingsDestination } from './components/SystemSettings.vue'
import { AI_SETTINGS_KEY, needsApiKey, readAiSettings, type AiSettings } from './utils/aiSettings'
import AiAssistant from './components/AiAssistant.vue'
import type { AssistantTarget, ApplyDiagram } from './utils/aiDiagram'
import { editorSessions } from './utils/editorSessions'
import { historyShortcut, isComposingKey } from './utils/editorInteraction'
import { updateFlowchartNodeAnnotation, type NodeAnnotation } from './utils/nodeAnnotation'
import { updateNodeAppearance, type NodeStyleChange } from './utils/nodeAppearance'
import { plainDiagram } from './utils/plainDiagram'
import WelcomeCard from "./components/WelcomeCard.vue"
import { LIBRARY_KEY, BACKUP_KEY, readSettings, availableTitle, flowDocumentTitle, type DocumentContent, type WorkDocument } from './utils/workDocuments'
import MermaidPreview from './components/MermaidPreview.vue'
import { suggestedDiagramTitle } from './utils/diagramTitle'
import { canRetryBatch, diagramName, downloadBase, type BatchFailure, type BatchReport } from './utils/exportNames'
import { batchItem, moveChartViews, type BatchItem, type ChartView } from './utils/batchScope'
import { defaultDiagramCode, diagramExamples, documentTemplates } from './data/examples'
import {
  renderMermaidDiagram,
  useMermaidRenderer,
} from './composables/useMermaidRenderer'
import {
  calculateCanvasSize,
  createBatchEntryName,
  createPngBlob,
  createZipArchive,
  downloadSvg,
  resolveBackgroundColor,
} from './utils/exportDiagram'
import { closeFence, editedDiagramIndex, scanMermaid, retainedDiagramIndex, type MermaidBlock } from './utils/extractMermaidBlocks'
import {
  deleteFlowchartEdge,
  updateFlowchartEdgeLabel,
  labelNewBranch,
  type FlowchartEdge,
  deleteFlowchartNodes,
  insertFlowchartEdge,
  getFlowchartNodeLabel,
  insertFlowchartStep,
  locateFlowchartEdge,
  insertFlowchartNode,
  insertFlowchartSiblingNode,
  reorderFlowchartNode,
  replaceMermaidBlockCode,
  updateFlowchartNodeLabel,
  type FlowchartNodeShape,
} from './utils/editFlowchartNode'
import {
  deleteMindmapNodes,
  insertMindmapNode,
  insertMindmapSibling,
  isMindmapSource,
  moveMindmapNode as moveMindmapNodeSource,
  reorderMindmapNode,
  shiftMindmapNode,
  toggleMindmapBranch,
  expandAllMindmapBranches,
  updateMindmapNodeAnnotation,
  updateMindmapNodeLabel,
  type MindmapNodeShape,
} from './utils/editMindmapNode'

const CODE_STORAGE_KEY = 'mermaid-image-studio:code'
const SETTINGS_STORAGE_KEY = 'mermaid-image-studio:settings'
// ponytail: ZIP 暂存于浏览器内存；需要超大批量时再改用文件系统流式写入。
const MAX_BATCH_DIAGRAMS = 50
const MAX_BATCH_PNG_BYTES = 200 * 1024 * 1024

const historyFocusTarget = ref<'editor' | 'preview'>('preview')
const documentId = ref('legacy')
const code = ref(readStoredCode())
const storedSettings = readStoredSettings()
const theme = ref(storedSettings.theme)
const layout = ref(storedSettings.layout)
const nodeSizing = ref(storedSettings.nodeSizing)
const background = ref(storedSettings.background)
const pngScale = ref(storedSettings.pngScale)
const pngPadding = ref(storedSettings.pngPadding)
const editorCollapsed = ref(false)
const sourceOnly = ref(false)
const viewKey = 'mermaid-image-studio:last-view'
watch(editorCollapsed, collapsed => { if (collapsed) sourceOnly.value = false }, { flush:'sync' })
watch([editorCollapsed, sourceOnly], ([canvas, source]) => {
  try {
    localStorage.setItem(viewKey, JSON.stringify({ id: documentId.value, mode: canvas ? 'canvas' : source ? 'source' : 'split' }))
  } catch { /* Work normally when storage is unavailable. */ }
})
const exportingType = ref<'svg' | 'zip' | ''>('')
const isExporting = computed(() => !!exportingType.value)
const activeDiagramIndex = ref(0)
const batchProgress = ref({ current: 0, total: 0 })
const toast = ref<{ message: string; type: 'success' | 'error'; undoVersion?: number } | null>(null)
const BatchNotice = defineAsyncComponent(() => import('./components/BatchNotice.vue'))
const DocumentTrail = defineAsyncComponent(() => import('./components/DocumentTrail.vue'))
const MermaidThumbnailList = defineAsyncComponent(() => import('./components/MermaidThumbnailList.vue'))
const thumbnails = ref<InstanceType<typeof MermaidThumbnailList>>()
const mermaidPreview = ref<InstanceType<typeof MermaidPreview> | null>(null)
const mermaidEditor = ref<InstanceType<typeof MermaidEditor> | null>(null)
const SystemSettings = lazyDialog(() => import('./components/SystemSettings.vue'))
const settingsEntry = ref<SettingsEntry>()
const aiSettings = shallowRef(readAiSettings())
const aiReady = computed(() => !!aiSettings.value?.model && (!!aiSettings.value.apiKey || !needsApiKey(aiSettings.value.base)))
const assistant = ref<InstanceType<typeof AiAssistant>>()
const documentBar = ref<InstanceType<typeof WorkDocumentBar>>()

const parsed = computed(() => scanMermaid(code.value))
const diagrams = computed(() => parsed.value.blocks)
const openFence = computed(() => parsed.value.open)
const activeDiagram = computed(() => diagrams.value[activeDiagramIndex.value] ?? null)
const activeDiagramCode = computed(() => activeDiagram.value?.code ?? '')
const isMarkdownInput = computed(() => {
  const first = diagrams.value[0]
  return !!openFence.value || (!!first && !!code.value.slice(0, first.startOffset).trim())
})

const loadedRevision = ref(0)
const previewTarget = computed(() => JSON.stringify([documentId.value, loadedRevision.value, activeDiagramIndex.value,
  diagrams.value.length, isMarkdownInput.value, activeDiagram.value?.title]))
// Local folding never enters documentContent, history, AI input or WebDAV.
const localView = ref<string>()
const exportScope = ref<'full' | 'visible'>('full')
const draftNode = shallowRef<{ id: string; parent: string | null; source: string }>()
const viewCode = computed(() => draftNode.value?.source ?? localView.value ?? activeDiagramCode.value)
const viewBlock = computed(() => activeDiagram.value && { ...activeDiagram.value, code: viewCode.value })
const fullCode = computed(() => viewCode.value.includes('mermaid-image-studio:fold:')
  ? expandAllMindmapBranches(viewCode.value) : viewCode.value)
let chartViews = new Map<number, ChartView>()
function chartView(source: string): ChartView | undefined {
  if (localView.value === undefined && !source.includes('mermaid-image-studio:fold:')) return
  return { source, view: localView.value ?? source, scope: exportScope.value }
}
function snapshotViews() {
  const views = new Map(chartViews)
  const current = chartView(activeDiagramCode.value)
  if (current) views.set(activeDiagramIndex.value, current)
  return views
}

function restoreViews(views: Map<number, ChartView>, resetScope = true) {
  chartViews = views
  const index = activeDiagramIndex.value
  const saved = views.get(index)
  views.delete(index)
  const active = saved?.source === activeDiagramCode.value ? saved : undefined
  localView.value = active && active.view !== active.source ? active.view : undefined
  if (resetScope) exportScope.value = active?.scope ?? 'full'
}

watch([activeDiagramCode, previewTarget, activeDiagramIndex, loadedRevision], (
  [, target, index, revision], [previous, oldTarget, oldIndex, oldRevision],
) => {
  if (revision !== oldRevision) chartViews.clear()
  else if (index !== oldIndex) {
    const saved = chartView(previous)
    if (saved) chartViews.set(oldIndex, saved)
  }
  restoreViews(chartViews, target !== oldTarget)
  draftNode.value = undefined
}, { flush: 'sync' })
const { preview, errorMessage, isRendering, lastGood, retry, markInput } = useMermaidRenderer(
  viewCode,
  theme,
  layout,
  nodeSizing,
  previewTarget,
  activeDiagramCode,
)

const needFull = computed(() => exportScope.value === 'full' && fullCode.value !== viewCode.value)
const renderedFull = useMermaidRenderer(computed(() => needFull.value ? fullCode.value ?? '' : ''),
  theme, layout, nodeSizing, previewTarget)
const exportImage = computed(() => !needFull.value ? preview.value
  : renderedFull.isRendering.value || renderedFull.errorMessage.value ? null : renderedFull.preview.value)
const exportError = computed(() => needFull.value && (fullCode.value === null || renderedFull.errorMessage.value)
  ? '无法导出完整脑图，请检查隐藏内容或选择当前视图。' : '')

const displayedErrorMessage = computed(() => {
  if (code.value.trim() && diagrams.value.length === 0) {
    if (openFence.value) return '第 ' + openFence.value.line + ' 行的 Mermaid 代码块未结束，请先补齐结束标记。'
    return '没有找到可渲染的 Mermaid 图表，请粘贴 Mermaid 代码或包含 ```mermaid 代码块的 Markdown。'
  }
  return errorMessage.value
})

const issue = computed(() => diagnoseDiagram(displayedErrorMessage.value,
  activeDiagram.value, activeDiagramIndex.value, diagrams.value.length))
const backgroundColor = computed(() => resolveBackgroundColor(background.value, theme.value))
const canUndo = computed(() => Boolean(mermaidEditor.value?.canUndo))
const canRedo = computed(() => Boolean(mermaidEditor.value?.canRedo))

let toastTimer: number | undefined
const toastPopover = Object.hasOwn(HTMLElement.prototype, 'popover')
const toastElement = ref<HTMLElement>()
function raiseToast() {
  const element = toastElement.value
  if (!toastPopover || !element?.isConnected || !toast.value) return
  // Fullscreen adds a new top layer entry above an already open popover.
  if (element.matches(':popover-open')) element.hidePopover()
  element.showPopover()
}
watch(toastElement, raiseToast, { flush: 'post' })
useCanvasNotice(toastElement, preview, 'toast')

function updateSource(source: string, caret?: number, history = false) {
  mermaidPreview.value?.cancelPendingFocus()
  // Capture before changing either reactive value. Inserting a block can
  // change the source at the old index before the selection moves with it.
  const views = chartViews.size || chartView(activeDiagramCode.value) ? snapshotViews() : undefined
  const previous = diagrams.value
  code.value = source
  const edited = editedDiagramIndex(source, diagrams.value, caret)
  activeDiagramIndex.value = edited >= 0 ? edited : retainedDiagramIndex(previous, diagrams.value, activeDiagramIndex.value)
  if (views) {
    const editing = history || caret !== undefined ? activeDiagramIndex.value : undefined
    restoreViews(moveChartViews(views, previous, diagrams.value, editing))
  }
  if (caret !== undefined && !history) {
    markInput()
    renderedFull.markInput()
  }
}

async function locateSource(line = activeDiagram.value?.startLine ?? 1) {
  if (mermaidPreview.value?.isFullscreen) await mermaidPreview.value.toggleFullscreen()
  editorCollapsed.value = false
  await nextTick()
  mermaidEditor.value?.locateLine(line)
}

function completeFence() {
  const fence = openFence.value
  if (!fence || isExporting.value || mermaidPreview.value?.saveInlineNodeLabel(false) === false) return
  const before = diagrams.value.length
  updateSource(closeFence(code.value, fence))
  if (diagrams.value.length > before) activeDiagramIndex.value = before
  void locateSource(fence.line)
  showToast('已在文末补齐结束标记，可撤销。', 'success', true)
}

function selectDiagram(index: number, failure?: string) {
  if (!diagrams.value[index]) return
  if (mermaidPreview.value?.saveInlineNodeLabel(false) === false) return
  activeDiagramIndex.value = index
  const error = failure || (!isRendering.value && previewTarget.value === lastErrorTarget.value ? displayedErrorMessage.value : '')
  if (error) void locateSource(diagnoseDiagram(error, activeDiagram.value, index, diagrams.value.length)?.line)
}

const documentContent = computed<DocumentContent>(() => ({
  code: code.value,
  settings: { theme: theme.value, layout: layout.value, nodeSizing: nodeSizing.value,
    background: background.value, pngScale: pngScale.value, pngPadding: pngPadding.value },
}))

function isFirstVisit() {
  try {
    return [LIBRARY_KEY, BACKUP_KEY, CODE_STORAGE_KEY, SETTINGS_STORAGE_KEY].every(key => localStorage.getItem(key) === null)
  } catch { return false }
}
const welcome = ref(isFirstVisit())
watch(code, () => { welcome.value = false })
function firstNode(source: string, id: string, title: string) {
  if (!canStart.value) return
  updateSource(source)
  void documents.rename(documents.library.value.activeId, title)
  editorCollapsed.value = true
  mermaidPreview.value?.setPendingNodeFocus(id)
}
function startWelcome(kind: 'flowchart' | 'mindmap' | 'blank') {
  if (!canStart.value) return
  updateSource(documentTemplates.find(item => item.id === kind)!.code)
  if (kind === 'blank') locateSource(1)
  else editorCollapsed.value = true
}
const documents = useWorkDocuments(documentContent, isExporting, loadDocument, welcome.value)
provide(workDocumentsKey, documents)
const { steps: flowTrail, busy: navigating, back: returnToFlow, follow: openLink, dismiss: endNavigation } =
  useSubflows(documents, activeDiagramIndex, editorCollapsed, sourceOnly, mermaidPreview, message => showToast(message,'error'))
// Offer a title only on an untouched, unnamed local document. A document
// awaiting upload must keep the name chosen when it was created.
function suggestBlankTitle(firstStep: string) {
  const doc = documents.active.value
  if (!doc || doc.titleMode === 'manual' || !/^未命名文档(?: \d+)?$/.test(doc.title) || doc.code.trim() || doc.revisions?.length ||
      doc.sync || doc.restoreHint || doc.pendingUpload || doc.uploadReceipt) return
  return availableTitle(documents.library.value.documents, flowDocumentTitle(firstStep))
}
function startBlankDiagram(source: string, nameFrom?: string, canvas?: boolean) {
  if (code.value.trim()) return
  const name = nameFrom && suggestBlankTitle(nameFrom)
  code.value = source
  if (canvas) editorCollapsed.value = true
  if (name) void documents.rename(documents.library.value.activeId, name)
}
const canStart = computed(() => {
  const doc = documents.active.value
  return welcome.value && code.value === defaultDiagramCode && doc?.title === '我的图表'
    && !doc.sync && !doc.pendingUpload && !doc.revisions?.length && !isExporting.value
})
watch(documentId, (id, previous) => {
  if (previous !== 'legacy') {
    sourceOnly.value = false
    welcome.value = false
    return
  }
  try {
    const saved = JSON.parse(localStorage.getItem(viewKey) ?? 'null')
    if (saved?.id === id && code.value.trim()) {
      editorCollapsed.value = saved.mode === 'canvas'
      sourceOnly.value = saved.mode === 'source'
    }
  } catch { /* Ignore an unreadable view preference. */ }
})
const sync = useDavSync(documents, showToast)
const configSync = useDavConfig(sync.directory, aiSettings, showToast)
const previousDraft = computed(() => documents.active.value?.revisions?.find(item => item.code.trim()))
async function undoClear() {
  const doc = documents.active.value
  if (!doc?.sync?.holdEmpty || !previousDraft.value) return
  if (!await documents.revise(doc.id, code.value, '恢复版本前', previousDraft.value.code)) {
    showToast('恢复失败，请打开「版本」核对原稿。', 'error')
  }
}
const lastErrorTarget = ref('')
const RestoredDocument = defineAsyncComponent(() => import('./components/RestoredDocument.vue'))
const RecoveryDialog = lazyDialog(() => import('./components/RecoveryDialog.vue'))
const viewingRecovery = ref(false)
const storedRecovery = computed(() => matchingRecovery(documents.active.value?.recovery,
  activeDiagram.value, activeDiagramIndex.value, diagrams.value.length))
const recoveryCode = computed(() => {
  const source = lastGood.value || storedRecovery.value?.code
  return issue.value && !localView.value && source && source !== activeDiagramCode.value ? source : ''
})
// Render the matching local snapshot separately. It must never become the
// current export, a new recovery checkpoint, or editable diagram source.
const recoveredPreview = shallowRef<typeof preview.value>(null)
const fallbackCode = computed(() => !preview.value && errorMessage.value && !isRendering.value
  ? recoveryCode.value : '')
watch([fallbackCode, previewTarget, theme, layout, nodeSizing], ([source, , palette, direction, sizing], _, cleanup) => {
  recoveredPreview.value = null
  if (!source) return
  const controller = new AbortController()
  cleanup(() => controller.abort())
  const { signal } = controller
  void renderMermaidDiagram(source, palette, direction, sizing, { signal }).then(result => {
    if (!signal.aborted) recoveredPreview.value = result
  }).catch(() => { /* Keep the original error and manual recovery controls. */ })
})
watch([issue, isRendering, previewTarget, activeDiagramCode], (_, __, cleanup) => {
  if (conversion.value || isRendering.value || localView.value !== undefined || !activeDiagram.value) return
  lastErrorTarget.value = issue.value ? previewTarget.value : ''
  const stored = storedRecovery.value?.code ?? ''
  const backup = issue.value ? lastGood.value || stored : ''
  if (stored === backup || backup === activeDiagramCode.value) return
  const item = { code: backup, title: activeDiagram.value.title, count: diagrams.value.length, index: activeDiagramIndex.value }
  const id = documentId.value
  const expected = code.value
  const timer = window.setTimeout(() => { void documents.rememberRecovery(id, expected, item) }, 350)
  cleanup(() => window.clearTimeout(timer))
}, { flush: 'post' })
watch([previewTarget, activeDiagramCode], () => { viewingRecovery.value = false })
function restoreDiagram() {
  const source = recoveryCode.value
  const next = source && activeDiagram.value && replaceMermaidBlockCode(code.value, activeDiagram.value, source)
  if (!next) { showToast('图表已经变化，请重新打开。', 'error'); return }
  viewingRecovery.value = false
  updateSource(next)
  showToast('已恢复这张图，可撤销。', 'success', true)
}

function closeSettings(destination?: SettingsDestination) {
  const returnToChat = settingsEntry.value === 'ai'
  settingsEntry.value = undefined
  if (destination) documentBar.value?.navigate(destination)
  else if (returnToChat) assistant.value?.focusChat()
  void nextTick(sync.afterDialogClose)
  configSync.resume()
}

function saveAssistant(settings: AiSettings | null) {
  aiSettings.value = settings
  showToast(settings ? 'AI 助手设置已保存到本地' : '已清除助手配置', 'success')
}
function updateAssistant(event: StorageEvent) {
  if (event.key !== AI_SETTINGS_KEY && event.key !== null) return
  aiSettings.value = readAiSettings()
  showToast('助手设置已在其他标签页更新', 'success')
}

// Tie each proposal to the exact editor revision, even for two identical Markdown blocks.
const editVersion = ref(0)
const sourceReplacement = ref(0)
function beforeSourceReplacement() {
  documents.protectReplacement()
  sourceReplacement.value++
}
watch([documentId, code, activeDiagramIndex], () => { editVersion.value++ }, { flush: 'sync' })
const assistantTarget = computed<AssistantTarget>(() => ({
  replacement: sourceReplacement.value,
  documentId: documentId.value, title: activeDiagram.value?.title, version: editVersion.value, index: activeDiagramIndex.value,
  count: diagrams.value.length, source: activeDiagramCode.value, markdown: isMarkdownInput.value,
  settings: documentContent.value.settings,
}))
const applySuggestion: ApplyDiagram = async (source, version, newDocument) => {
  const { assistantEdit } = await import('./utils/aiDiagram')
  if (isExporting.value || mermaidPreview.value?.saveInlineNodeLabel(false) === false) return false
  if (newDocument) {
    if (documentBar.value?.askAiCopy(source)) return true
    if (!await documents.createFromDiagram(source)) return false
    showToast('已存为新文档，原文档已保留', 'success')
    return true
  }
  if (version !== editVersion.value) {
    showToast('原图已修改，请重新生成或另存为新文档。', 'error')
    return false
  }
  const next = assistantEdit(code.value, activeDiagramIndex.value, source)
  if (next === null) {
    showToast('无法安全写入当前文档，请另存为新文档。', 'error')
    return false
  }
  if (next === code.value) { showToast('当前图已是此版本', 'success'); return true }
  updateSource(next)
  showToast('图表已更新，可撤销', 'success', true)
  return true
}

const TableImport = lazyDialog(() => import('./components/TableImport.vue'))
const tableInput = shallowRef<{ file?: File; text?: string }>()
const ScreenshotImport = lazyDialog(() => import('./components/ScreenshotImport.vue'))
const screenshot = shallowRef<{ file?: File }>()
function openScreenshot(file?: File) {
  if (!isExporting.value) screenshot.value = { file }
}
function onPaste(event: ClipboardEvent) {
  if (event.defaultPrevented || screenshot.value || isExporting.value || document.querySelector('dialog[open]')) return
  const image = pastedImage(event)
  if (image) openScreenshot(image)
}

provide(aiToolsKey, { screenshot: openScreenshot, target: assistantTarget, settings: aiSettings, apply: applySuggestion, configure: () => { settingsEntry.value = 'ai' } })
const sessions = editorSessions()
watch(() => documents.library.value.documents.map(doc => doc.id), sessions.prune)
function loadDocument(document: WorkDocument, external: boolean) {
  const switching = document.id !== documentId.value
  const session = switching ? sessions.take(document.id, document.code) : undefined
  const previous = diagrams.value
  if (switching) {
    toast.value = null
    const editor = mermaidEditor.value
    if (editor && documents.findDocument(documentId.value)) {
      sessions.park(documentId.value, { ...editor.saveSession(), index: activeDiagramIndex.value, views: snapshotViews() })
    }
  } else if (document.code !== code.value) {
    if (external) mermaidEditor.value?.resetHistory(document.code)
    else sourceReplacement.value++
  }
  loadedRevision.value++
  documentId.value = document.id
  code.value = document.code
  if (!document.code.trim()) editorCollapsed.value = false
  theme.value = document.settings.theme
  layout.value = document.settings.layout
  nodeSizing.value = { ...document.settings.nodeSizing }
  background.value = document.settings.background
  pngScale.value = document.settings.pngScale
  pngPadding.value = document.settings.pngPadding
  const index = switching ? session?.index ?? 0 : retainedDiagramIndex(previous, diagrams.value, activeDiagramIndex.value)
  activeDiagramIndex.value = index
  if (session) {
    restoreViews(session.views)
    const revision = loadedRevision.value
    nextTick(() => {
      if (revision === loadedRevision.value) mermaidEditor.value?.restoreSession(session)
    })
  }
}

const TextDiagramPreview = defineAsyncComponent(() => import('./components/TextDiagramPreview.vue'))
const conversion = computed(() => displayedErrorMessage.value && !isRendering.value && !openFence.value
  ? plainDiagram(code.value) : undefined)
async function useTextDiagram(copy: boolean) {
  const diagram = conversion.value
  if (!diagram || documents.writing.value) return
  const ok = copy ? await documents.createFromDiagram(diagram.code, diagram.name)
    : await documents.revise(documentId.value, code.value, '文字转换前', diagram.code, diagram.name)
  if (!ok) showToast('未能保存转换结果，请检查保存状态后重试。', 'error')
  else showToast(copy ? '已另存副本，原文未修改' : '已生成图表，原文已存入版本历史', 'success', !copy)
}

const SourceDialog = lazyDialog(() => import('./components/SourceDialog.vue'))
const sourceAction = shallowRef<DiagramExample | 'history' | 'clear'>()
function openSourceAction(action: NonNullable<typeof sourceAction.value>) {
  if (isExporting.value || mermaidPreview.value?.saveInlineNodeLabel(false) === false) return
  if (typeof action === 'object' && !code.value.trim()) {
    updateSource(action.code)
    return
  }
  sourceAction.value = action
}

function rememberEditingSurface(event: FocusEvent) {
  if (!(event.target instanceof Element)) return
  if (event.target.closest('.editor-panel')) historyFocusTarget.value = 'editor'
  else if (event.target.closest('.preview-panel')) historyFocusTarget.value = 'preview'
}

function navigateHistory(action: 'undo' | 'redo') {
  const undoing = action === 'undo'
  if (!(undoing ? canUndo : canRedo).value) return false
  const restoreEditor = historyFocusTarget.value === 'editor'
  const previous = activeDiagramCode.value
  mermaidEditor.value?.navigateHistory(action, restoreEditor)
  if (!restoreEditor && previous !== activeDiagramCode.value) mermaidPreview.value?.prepareHistoryNavigation()
  showToast(undoing ? '已撤销上一步操作' : '已重做上一步操作', 'success')
  return true
}

// Inline node editing intentionally stops bubbling. Capture this shortcut so
// it commits that text and never opens the browser's "Save page" dialog.
function saveShortcut(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey ||
    event.key.toLowerCase() !== 's' || event.defaultPrevented || isComposingKey(event)) return
  event.preventDefault()
  if (event.repeat || document.querySelector('dialog[open]') ||
    (event.target instanceof Element && event.target.closest('#ai-chat, [contenteditable="true"]'))) return
  if (mermaidPreview.value?.saveInlineNodeLabel(false) === false) return
  document.querySelector<HTMLInputElement>('.document-title input:focus')?.blur()
  void nextTick(sync.save)
}

function handleGlobalHistoryShortcut(event: KeyboardEvent) {
  const action = historyShortcut(event)
  if (!action || event.defaultPrevented) return
  const target = event.target
  if (target instanceof HTMLElement && target.isContentEditable) return
  if (target instanceof Element && target.closest('dialog, textarea, input, select, [contenteditable="true"]')) return
  if (navigateHistory(action)) event.preventDefault()
}

const deliveryTitle = computed(() => {
  const doc = documents.active.value
  const name = doc?.title ?? '图表'
  const unnamed = /^未命名文档(?: \d+)?$/.test(name) || (name === '我的图表' && code.value !== defaultDiagramCode)
  if (doc?.titleMode !== 'manual' && unnamed && diagrams.value.length === 1 && !activeDiagram.value?.title) {
    const label = suggestedDiagramTitle(activeDiagramCode.value)
    if (label) return label
  }
  return name
})
const exportTitle = computed(() => diagramName(deliveryTitle.value, activeDiagram.value?.title ?? null,
  activeDiagramIndex.value, diagrams.value.length))
const batchReport = shallowRef<BatchReport>()
const batchCurrent = computed(() => !!batchReport.value && canRetryBatch(batchReport.value, diagrams.value))
watch([documentId, loadedRevision], () => { batchReport.value = undefined })

function locateFailure(position: number) {
  const failure = batchReport.value?.failures[position]
  if (failure && batchCurrent.value) selectDiagram(failure.index, failure.message)
}

function imagePayload(title?: string) {
  const source = fullCode.value
  if (!source || (exportScope.value === 'visible' && source !== viewCode.value)) {
    throw new Error('请切换到完整脑图后再包含可编辑源码。')
  }
  return encodeImageDocument(source, title || activeDiagram.value?.title || exportTitle.value, documentContent.value.settings)
}

async function exportAsSvg(name: string, editable = false) {
  const svg = exportImage.value?.exportSvg
  if (!svg || isRendering.value || displayedErrorMessage.value) return

  exportingType.value = 'svg'
  try {
    const payload = editable ? imagePayload() : undefined
    downloadSvg(svg, backgroundColor.value, name, payload)
    showToast('SVG 矢量图已导出', 'success')
  } catch (error) {
    showToast(getErrorMessage(error), 'error')
  } finally {
    exportingType.value = ''
  }
}

const BatchScopeDialog = lazyDialog(() => import('./components/BatchScopeDialog.vue'))
const batchReview = shallowRef<{ items: BatchItem[]; retry: boolean }>()
watch([code, loadedRevision], () => { batchReview.value = undefined })

function confirmBatch(sources: string[]) {
  if (!batchReview.value) return
  const { retry } = batchReview.value
  batchReview.value = undefined
  void exportAllAsZip(retry, sources)
}

function prepareZip(delay?: number) {
  const ready = diagrams.value.length <= MAX_BATCH_DIAGRAMS && !openFence.value && !localView.value && !chartViews.size
  thumbnails.value?.prepareZip(pngScale.value, pngPadding.value, ready ? delay : undefined)
}

async function exportAllAsZip(retryFailed = false, sources?: string[]) {
  if (diagrams.value.length < 2 || isExporting.value) return
  if (diagrams.value.length > MAX_BATCH_DIAGRAMS) {
    showToast(`一次最多打包 ${MAX_BATCH_DIAGRAMS} 张图，请分批导出。`, 'error')
    return
  }

  const blocks = [...diagrams.value]
  if (retryFailed && !batchCurrent.value) return
  const indices = retryFailed ? batchReport.value!.failures.map(item => item.index) : blocks.map((_, i) => i)
  if (!sources && (openFence.value || localView.value || chartViews.size || code.value.includes('mermaid-image-studio:fold:'))) {
    const items = indices.map(i => batchItem(blocks[i], i, i === activeDiagramIndex.value
      ? { source: blocks[i].code, view: viewCode.value, scope: exportScope.value } : chartViews.get(i)))
    if (openFence.value || items.some(item => item.review)) {
      batchReview.value = { items, retry: retryFailed }
      return
    }
  }
  const batch = indices.map((i, position) => sources ? { ...blocks[i], code: sources[position] } : blocks[i])
  const revision = loadedRevision.value
  const archiveName = downloadBase(documents.active.value?.title ?? '图表') + (retryFailed ? '-补导.zip' : '.zip')
  const palette = theme.value, direction = layout.value, sizing = { ...nodeSizing.value }
  const scale = pngScale.value, color = backgroundColor.value, padding = pngPadding.value
  const canvas = document.createElement('canvas')
  const archive = createZipArchive()
  const failures: BatchFailure[] = []
  let totalBytes = 0
  let limitError = ''
  exportingType.value = 'zip'
  batchProgress.value = { current: 1, total: batch.length }

  // Reserve pixels until each snapshot has been written. Never hold more
  // than 32 MB of small bitmaps or one large bitmap, even on slow downloads.
  const queue: { pixels: number; result: Promise<Blob | { error: unknown }> }[] = []
  let reserved = 0, written = 0
  async function writeNext() {
    const { pixels, result } = queue.shift()!
    const index = indices[written++]
    const { title } = blocks[index]
    try {
      const image = await result
      if ('error' in image) throw image.error
      if (totalBytes + image.size > MAX_BATCH_PNG_BYTES) {
        limitError = '批量 PNG 总大小超过 200 MB，请降低清晰度或分批导出。'
        for (const skipped of indices.slice(written - 1)) {
          failures.push({ index: skipped, title: blocks[skipped].title, message: limitError })
        }
        return
      }
      await archive.addFile(createBatchEntryName(title ?? '', index), image)
      totalBytes += image.size
    } catch (error) {
      failures.push({ index, title, message: getErrorMessage(error) })
    } finally {
      reserved -= pixels
      batchProgress.value.current = Math.min(written + 1, batch.length)
    }
  }
  try {
    for (const [position, diagram] of batch.entries()) {
      if (queue.length === 4) await writeNext()
      if (limitError) break
      try {
        const { exportSvg, dimensions } = await renderMermaidDiagram(diagram.code, palette, direction, sizing, { priority: 'export' })
        const { width, height } = calculateCanvasSize(dimensions, scale, padding)
        const pixels = width * height
        while (!limitError && reserved && reserved + pixels > 8_000_000) await writeNext()
        if (limitError) break
        reserved += pixels
        const image = thumbnails.value?.imageFor(indices[position], exportSvg)
        const result = createPngBlob(exportSvg, scale, color, padding, { canvas, image }).then(({ blob }) => blob, error => ({ error }))
        queue.push({ pixels, result })
      } catch (error) {
        queue.push({ pixels: 0, result: Promise.resolve({ error }) })
      }
    }
    while (!limitError && queue.length) await writeNext()
    if (revision === loadedRevision.value) batchReport.value = failures.length ? { blocks, failures } : undefined
    const count = batch.length - failures.length
    if (!count) throw new Error(limitError || '所有图表都导出失败，请检查 Mermaid 语法或降低 PNG 清晰度。')
    if (failures.length) {
      const report = failures.map(({ index, title, message }) =>
        `${index + 1}. ${title ?? `第 ${index + 1} 张图`}\n${message}`).join('\n\n')
      await archive.addFile('导出失败.txt', report)
    }
    await archive.finish(archiveName)
    showToast(failures.length ? `ZIP 已导出：成功 ${count} 张，失败 ${failures.length} 张`
      : retryFailed ? `已补导 ${count} 张 PNG` : `ZIP 已导出：共 ${count} 张 PNG`, 'success')
  } catch (error) {
    showToast(getErrorMessage(error), 'error')
  } finally {
    exportingType.value = ''
    batchProgress.value = { current: 0, total: 0 }
  }
}

function commitDiagram(diagram: MermaidBlock, source: string | null, error: string) {
  const original = activeDiagram.value
  const body = source !== null && localView.value !== undefined && isMindmapSource(diagram.code)
    ? persistMindmapEdit(activeDiagramCode.value, source) : source
  const next = body === null || !original || diagram.code !== viewCode.value ? null
    : replaceMermaidBlockCode(code.value, original, body)
  if (next === null) {
    if (error) showToast(error, 'error')
    return false
  }
  code.value = next
  localView.value = source !== null && source !== body ? source : undefined
  return true
}

// Mutations operate on the displayed block. Keep the stale-source check,
// folded view, undo record and success notice together for every command.
function diagramAction<Args extends unknown[]>(
  edit: (code: string, ...args: Args) => string | null | undefined,
  feedback: {
    success?: string | ((code: string, ...args: Args) => string)
    invalid?: string
    stale?: string
  },
) {
  const { success, invalid = '', stale = invalid } = feedback
  return (...args: Args) => {
    const diagram = viewBlock.value
    if (!diagram) return
    const next = edit(diagram.code, ...args)
    if (next === undefined || !commitDiagram(diagram, next, next === null ? invalid : stale)) return
    if (success) showToast(typeof success === 'string' ? success : success(diagram.code, ...args), 'success', true)
  }
}

const applyAnnotation = diagramAction(
  (code, id: string, note: NodeAnnotation) =>
    (isMindmapSource(code) ? updateMindmapNodeAnnotation : updateFlowchartNodeAnnotation)(code, id, note),
  { success: '备注已保存，可撤销。', invalid: '无法定位节点，请重新打开备注。' },
)
function annotateNode(nodeId: string, annotation: NodeAnnotation) {
  try { applyAnnotation(nodeId, annotation) }
  catch (error) { showToast(error instanceof Error ? error.message : '备注保存失败。', 'error') }
}

function styleNodes(nodeIds: string[], appearance: NodeStyleChange) {
  const diagram = viewBlock.value
  if (!diagram) return
  const updated = updateNodeAppearance(diagram.code, nodeIds, appearance)
  if (updated === diagram.code || !commitDiagram(diagram, updated, '无法修改这些节点，请重新选择后再试。')) return
  const message = appearance === 'resetColors' ? '已恢复原色' : appearance ? '节点外观已更新' : '已移除节点自定义外观'
  showToast(message + '，可撤销。', 'success', true)
  return updated ?? undefined
}

function cancelInsert() {
  if (!draftNode.value) return
  draftNode.value = undefined
  toast.value = null
}

watch(errorMessage, error => {
  if (error && draftNode.value) {
    cancelInsert()
    showToast('暂时无法在这里插入节点，原图已保留。', 'error')
  }
})

function editPreviewText(original: string, next: string | null) {
  const diagram = viewBlock.value
  if (!diagram || diagram.code !== original || draftNode.value) return false
  return commitDiagram(diagram, next, '无法应用此文字，请检查字段格式或特殊字符。')
}

async function applyFlowEdit(original: string, next: string | null, message?: string) {
  const diagram = viewBlock.value
  const version = editVersion.value
  if (!diagram || diagram.code !== original || draftNode.value || next === original || next === null) return false
  try {
    await renderMermaidDiagram(next, theme.value, layout.value, nodeSizing.value)
  } catch {
    showToast('修改后的图表无法渲染，已保留原稿。', 'error')
    return false
  }
  if (version !== editVersion.value || draftNode.value) return false
  if (!commitDiagram(diagram, next, '图表已变化，请重新选择。')) return false
  if (message) showToast(message, 'success', true)
  return true
}

function editNodeLabel(nodeId: string, nextLabel: string) {
  const diagram = viewBlock.value
  if (!diagram) return false
  const draft = draftNode.value
  if (draft && draft.id !== nodeId) return false
  const update = isMindmapSource(diagram.code) ? updateMindmapNodeLabel : updateFlowchartNodeLabel
  const next = update(diagram.code, nodeId, nextLabel)
  if (!commitDiagram(diagram, next, '无法定位这个节点，请重新双击或在左侧源码中编辑。')) return false
  showToast(draft ? '已插入节点，可撤销。' : '节点文字已更新，可撤销。', 'success', true)
  return true
}

function insertNode(
  shape: FlowchartNodeShape,
  label: string,
  afterNodeId: string | null,
  relation: 'child' | 'sibling',
  tentative = false,
  branchLabel?: string,
) {
  const diagram = viewBlock.value
  if (!diagram || draftNode.value) return null
  const mindmap = isMindmapSource(diagram.code)
  const sibling = relation === 'sibling'
  const mindmapShape: MindmapNodeShape = shape === 'diamond' ? 'hexagon' : shape
  const inserted = mindmap
    ? sibling
      ? insertMindmapSibling(diagram.code, afterNodeId, label, mindmapShape)
      : insertMindmapNode(diagram.code, mindmapShape, label, afterNodeId)
    : sibling && afterNodeId
      ? insertFlowchartSiblingNode(diagram.code, shape, label, afterNodeId)
      : insertFlowchartNode(diagram.code, shape, label, afterNodeId)
  if (!inserted) {
    showToast('暂时无法在这里插入节点，请重新选择或在左侧源码中编辑。', 'error')
    return null
  }
  const id = 'nodeId' in inserted ? inserted.nodeId : `node_${inserted.nodeIndex}`
  if (branchLabel && afterNodeId && !mindmap) {
    const named = labelNewBranch(inserted.source, { fromNodeId: afterNodeId, toNodeId: id }, branchLabel)
    if (!named) return null
    inserted.source = named
  }
  if (tentative) {
    // Only the canvas sees the placeholder. One confirmed edit reaches
    // source, undo, auto-save and sync, regardless of the time spent typing.
    draftNode.value = { id, parent: afterNodeId, source: inserted.source }
    return id
  }
  if (!commitDiagram(diagram, inserted.source, '源码已经变化，请重新选择节点。')) return null
  const kind = sibling ? '同级节点' : afterNodeId ? '子节点' : '独立节点'
  showToast(`已插入${kind}，可撤销。`, 'success', true)
  return id
}

function deleteNodes(nodeIds: string[]) {
  const diagram = viewBlock.value
  if (!diagram || !nodeIds.length) return
  const mindmap = isMindmapSource(diagram.code)
  const remove = mindmap ? deleteMindmapNodes : deleteFlowchartNodes
  const next = remove(diagram.code, nodeIds)
  const error = mindmap && nodeIds.includes('node_0')
    ? '脑图根节点不能删除，请取消选择根节点后重试。'
    : '暂时无法安全删除，请重新选择节点或在左侧源码中编辑。'
  if (!commitDiagram(diagram, next, error)) return
  const related = mindmap ? '子树' : '连线'
  showToast(`已删除选中的节点及相关${related}，可用一次撤销恢复。`, 'success', true)
}

function previewLine(line: number, keepFocus: boolean) {
  const block = activeDiagram.value
  if (!block || block.code !== viewCode.value || editorCollapsed.value) return
  mermaidEditor.value?.locateLine(block.startLine + line - 1, keepFocus)
}

function locateEdge(edge: FlowchartEdge) {
  const block = activeDiagram.value
  if (block) void locateSource(block.startLine - 1 + locateFlowchartEdge(block.code, edge))
}

function insertStep(edge: FlowchartEdge, label: string) {
  const diagram = viewBlock.value
  if (!diagram) return null
  const step = insertFlowchartStep(diagram.code, edge, label)
  if (!step || !commitDiagram(diagram, step.source, '')) {
    showToast('无法安全拆分这条连线，请在源码中编辑。', 'error')
    locateEdge(edge)
    return null
  }
  showToast('已插入步骤，原连线条件保留在前半段。可撤销。', 'success', true)
  return step.nodeId
}

const editEdgeLabel = diagramAction(updateFlowchartEdgeLabel, {
  success: '连接线文字已更新，可撤销。', invalid: '无法安全修改这条连线，请重新打开编辑。',
})
const deleteEdge = diagramAction(deleteFlowchartEdge, {
  success: '连线已删除，可在左侧撤销。', invalid: '暂时无法安全删除这条连线，请在左侧源码中编辑。',
  stale: '源码已经变化，请重新打开连线菜单后再试。',
})
const moveNode = diagramAction(
  (code, id: string, parent: string) => isMindmapSource(code) ? moveMindmapNodeSource(code, id, parent) : undefined,
  {
    success: '节点及其子树已移动，可在左侧撤销。', invalid: '暂时无法移动这个节点，请重新选择目标父节点。',
    stale: '源码已经变化，请重新打开节点菜单后再试。',
  },
)
const shiftNode = diagramAction(shiftMindmapNode, { stale: '源码已经变化，请重新选择节点后再试。' })
const reorderNode = diagramAction(
  (code, id: string, target: string) => (isMindmapSource(code) ? reorderMindmapNode : reorderFlowchartNode)(code, id, target),
  {
    success: '节点顺序已调整，可用撤回恢复。', invalid: '暂时无法安全调整这个节点，请通过左侧源码排序。',
    stale: '源码已经变化，请重新拖拽排序。',
  },
)
const connectNodes = diagramAction(insertFlowchartEdge, {
  success(code, from, to) {
    const name = (id: string) => getFlowchartNodeLabel(code, id) || id
    return `已连接「${name(from)}」→「${name(to)}」`
  },
  invalid: '无法建立连线，请检查节点是否有效，不能自连接或重复连线。允许已有路径和回路。',
  stale: '源码已经变化，请重新拖拽连线。',
})

function setView(source: string | null) {
  if (source === null) { showToast('内容过大或异常，请逐个展开分支。', 'error'); return }
  localView.value = source === activeDiagramCode.value ? undefined : source
}

function toggleBranch(nodeId: string) {
  setView(toggleMindmapBranch(viewCode.value, nodeId))
}

function shareView() {
  const diagram = activeDiagram.value
  if (!diagram || localView.value === undefined || isRendering.value || displayedErrorMessage.value) return
  const next = replaceMermaidBlockCode(code.value, diagram, viewCode.value)
  if (next === null) { showToast('源码已变化，请重新选择分支。', 'error'); return }
  code.value = next
  showToast('已将当前展开状态写入文档，可撤销。', 'success', true)
}

function undoToast() {
  if (toast.value?.undoVersion === editVersion.value && !draftNode.value) navigateHistory('undo')
}

function showToast(message: string, type: 'success' | 'error', undoable = false) {
  window.clearTimeout(toastTimer)
  toast.value = { message, type, undoVersion: undoable ? editVersion.value : undefined }
  toastTimer = window.setTimeout(() => {
    toast.value = null
  }, 3_200)
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '导出失败，请稍后重试。'
}

function readStoredCode(): string {
  try {
    return localStorage.getItem(CODE_STORAGE_KEY) ?? defaultDiagramCode
  } catch {
    return defaultDiagramCode
  }
}

function readStoredSettings() {
  try {
    if (localStorage.getItem(SETTINGS_STORAGE_KEY) === null && localStorage.getItem(CODE_STORAGE_KEY) === null) {
      return readSettings({ theme: 'indigo' })
    }
    return readSettings(JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}'))
  } catch {
    return readSettings()
  }
}

onMounted(() => {
  window.addEventListener('paste', onPaste)
  window.addEventListener('keydown', handleGlobalHistoryShortcut)
  window.addEventListener('storage', updateAssistant)
  window.addEventListener('keydown', saveShortcut, true)
})

onBeforeUnmount(() => {
  window.clearTimeout(toastTimer)
  window.removeEventListener('paste', onPaste)
  window.removeEventListener('keydown', handleGlobalHistoryShortcut)
  window.removeEventListener('storage', updateAssistant)
  window.removeEventListener('keydown', saveShortcut, true)
})
</script>

<template>
  <div class="app-shell" @focusin="rememberEditingSurface" @fullscreenchange="raiseToast">
    <header class="app-header">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true"><Workflow :size="22" /></span>
        <h1>Mermaid 图像工坊</h1>
      </div>

      <TableImport v-if="tableInput" v-bind="tableInput" @created="showToast($event, 'success')" @close="tableInput = undefined" />
      <ScreenshotImport v-if="screenshot" :file="screenshot.file" @created="showToast($event, 'success')" @close="screenshot = undefined" />
      <WorkDocumentBar ref="documentBar" @screenshot="openScreenshot" @table="tableInput = { file: $event }" @versions="openSourceAction('history')" :diagram-invalid="!conversion && !!issue && !isRendering" :documents="documents" :sync="sync" :disabled="isExporting" @settings="settingsEntry = $event"
        @blank-created="locateSource(1)"
        @upload-error="showToast($event, 'error')" @imported="showToast($event, 'success')"
        @cleared="count => showToast(`已将 ${count} 份文档移到回收站，已打开空白文档`, 'success')" />
      <div class="header-actions">
        <div class="header-history" aria-label="编辑历史">
          <button
            class="history-control"
            type="button"
            :disabled="!canUndo"
            aria-label="撤销上一步操作"
            title="撤销（Cmd/Ctrl+Z）"
            @click="navigateHistory('undo')"
          >
            <Undo2 :size="15" aria-hidden="true" />
            <span>撤销</span>
          </button>
          <button
            class="history-control"
            type="button"
            :disabled="!canRedo"
            aria-label="重做上一步操作"
            title="重做（Cmd/Ctrl+Shift+Z）"
            @click="navigateHistory('redo')"
          >
            <Redo2 :size="15" aria-hidden="true" />
            <span>重做</span>
          </button>
        </div>
        <ShortcutHelp />
        <button type="button" class="history-control settings-trigger" aria-label="系统设置" title="系统设置"
          aria-haspopup="dialog" @click="settingsEntry = 'dav'">
          <Settings :size="16" aria-hidden="true" /><span>系统设置</span>
        </button>
        <AiAssistant ref="assistant" :target="assistantTarget" :apply="applySuggestion" :busy="isExporting"
          :settings="aiSettings" :fullscreen="!!mermaidPreview?.isFullscreen" @settings="settingsEntry = 'ai'" />
        <a
          class="header-link"
          href="https://github.com/duolabmeng6/mermaid_to_png"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="打开 GitHub 仓库"
          title="GitHub 仓库"
        >
          <FolderGit2 :size="15" />
          <span>GitHub 仓库</span>
        </a>
        <a
          class="header-link"
          href="https://mermaid.js.org/intro/"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="打开 Mermaid 语法文档"
          title="Mermaid 语法文档"
        >
          <BookOpen :size="15" />
          <span>语法文档</span>
        </a>
      </div>
    </header>
    <DocumentTrail v-if="flowTrail.length" :steps="flowTrail" :disabled="navigating || isExporting"
      :title="activeDiagram?.title || documents.active.value?.title || '当前图'" @back="returnToFlow" @dismiss="endNavigation" />
    <RestoredDocument v-if="documents.active.value?.restoreHint" :key="documentId" :sync="sync" :documents="documents"
      :doc="documents.active.value" @settings="settingsEntry = 'dav'" />
    <SystemSettings v-if="settingsEntry" :entry="settingsEntry" :sync="sync" :config-sync="configSync" :documents="documents" :ai="aiSettings"
      :disabled="isExporting" @close="closeSettings" @saved="saveAssistant" />

    <SourceDialog v-if="sourceAction" :action="sourceAction" :canvas="editorCollapsed" :documents="documents" :source="code"
      :count="diagrams.length" @gallery="mermaidEditor?.openGallery(true)" @close="sourceAction = undefined" @done="showToast($event, 'success')" />
    <RecoveryDialog v-if="viewingRecovery && recoveryCode" :source="recoveryCode" :settings="documentContent.settings"
      @close="viewingRecovery = false" @restore="restoreDiagram" />
    <div v-if="sync.link.value?.holdEmpty" class="draft-guard" role="status">
      <strong>已暂停上传空稿</strong>
      <span>继续输入即可恢复原同步方式。确认后，云端文件也会清空。</span>
      <button v-if="previousDraft" type="button" @click="undoClear">恢复原稿</button>
      <button type="button" :disabled="!sync.connected.value || !sync.canRequest.value || sync.busy.value"
        @click="sync.confirmEmpty">确认同步空稿</button>
    </div>
    <main class="workspace">
      <div
        class="workspace-grid"
        :class="{
          'has-multiple-diagrams': diagrams.length > 1,
          'is-editor-collapsed': editorCollapsed,
          'source-only': sourceOnly,
        }"
      >
        <MermaidEditor
          :key="`editor-${documentId}`"
          ref="mermaidEditor"
          :model-value="code"
          @update:model-value="updateSource"
          @replace-all="beforeSourceReplacement"
          v-model:collapsed="editorCollapsed" v-model:source-only="sourceOnly"
          :examples="diagramExamples"
          :issue="issue"
          :can-recover="!!recoveryCode"
          :fence-line="openFence?.line"
          :exporting="isExporting"
          @locate-fence="locateSource(openFence?.line)"
          @complete-fence="completeFence"
          @locate="locateSource(issue?.line)"
          @retry="retry"
          @recover="viewingRecovery = true"
          :error-message="conversion ? '' : displayedErrorMessage" :converting="!!conversion"
          :is-rendering="isRendering"
          :diagram-count="diagrams.length"
          :is-markdown-input="isMarkdownInput"
          @example="openSourceAction"
          @versions="openSourceAction('history')"
          @clear="openSourceAction('clear')"
        >
          <WelcomeCard v-if="canStart" @table="tableInput = { text: $event }" @first="firstNode" @generate="updateSource($event)" :disabled="isExporting" :configured="aiReady"
            @start="startWelcome" @dismiss="welcome = false" @templates="mermaidEditor?.openGallery()"
            @assistant="assistant?.show()" @import-file="documentBar?.importFile()" />
        </MermaidEditor>

        <MermaidThumbnailList ref="thumbnails"
          v-if="diagrams.length > 1"
          :active-diagram-index="activeDiagramIndex"
          @update:active-diagram-index="selectDiagram"
          :diagrams="diagrams"
          :theme="theme"
          :layout="layout"
          :node-sizing="nodeSizing"
          :background-color="backgroundColor"
          :is-exporting="isExporting"
        />

        <TextDiagramPreview v-if="conversion" :diagram="conversion" :settings="documentContent.settings"
          :busy="documents.writing.value || isExporting" :synced="!!sync.link.value"
          @use="useTextDiagram(false)" @copy="useTextDiagram(true)" @edit="locateSource(1)" />
        <MermaidPreview v-else
          ref="mermaidPreview" :canvas-only="editorCollapsed" :ai-ready="aiReady"
          :key="`preview-${documentId}`"
          v-model:theme="theme"
          v-model:layout="layout"
          v-model:node-sizing="nodeSizing"
          v-model:background="background"
          v-model:png-scale="pngScale"
          v-model:png-padding="pngPadding"
          :preview="preview ?? recoveredPreview"
          :active-diagram-code="viewCode"
          :full-code="fullCode"
          :local-view="localView !== undefined"
          :export-image="exportImage" :image-payload="imagePayload"
          :export-error="exportError"
          v-model:export-scope="exportScope"
          :download-title="exportTitle" :delivery-title="diagrams.length === 1 ? deliveryTitle : exportTitle"
          :diagram-title="activeDiagram?.title || documents.active.value?.title || '当前图'"
          :issue-hint="issue?.hint"
          @locate-source="locateSource(issue?.line)"
          @assistant="assistant?.show()"
          :suggest-blank-title="suggestBlankTitle" @start-diagram="startBlankDiagram"
          :active-diagram-index="activeDiagramIndex"
          :error-message="displayedErrorMessage"
          :is-rendering="isRendering"
          :is-exporting="isExporting"
          :exporting-type="exportingType"
          :background-color="backgroundColor"
          :diagram-count="diagrams.length"
          :batch-progress="batchProgress"
          @export-svg="exportAsSvg"
          @export-zip="exportAllAsZip"
          @prepare-zip="prepareZip"
          :edit-preview-text="editPreviewText"
          :edit-node-label="editNodeLabel"
          :apply-flow-edit="applyFlowEdit"
          :style-nodes="styleNodes"
          @open-link="openLink" @linked="showToast($event, 'success')"
          @annotate-node="annotateNode"
          :insert-node="insertNode"
          :draft-node="draftNode"
          @cancel-insert="cancelInsert"
          :insert-step="insertStep"
          @preview-line="previewLine"
          @locate-edge="locateEdge"
          @delete-nodes="deleteNodes"
          @delete-edge="deleteEdge"
          @edit-edge-label="editEdgeLabel"
          @connect-nodes="connectNodes"
          @reorder-node="reorderNode"
          @shift-node="shiftNode"
          @toggle-branch="toggleBranch"
          @set-view="setView"
          @share-view="shareView"
          @move-node="moveNode"
        >
          <template #batch>
            <BatchScopeDialog v-if="batchReview" :items="batchReview.items" :fence-line="openFence?.line"
              @locate="batchReview = undefined; locateSource(openFence?.line)"
              @cancel="batchReview = undefined" @confirm="confirmBatch" />
            <BatchNotice v-if="batchReport" :report="batchReport" :current="batchCurrent" :busy="isExporting || !!draftNode"
              @locate="locateFailure" @retry="exportAllAsZip(true)" @dismiss="batchReport = undefined" />
          </template>
          <div id="preview-toast-host" role="status" aria-label="操作提示" aria-atomic="true">
            <Transition name="toast">
              <div v-if="toast" ref="toastElement" :popover="toastPopover ? 'manual' : undefined" class="toast" :class="'toast--' + toast.type">
                <span class="toast-dot" />{{ toast.message }}
                <button v-if="toast.undoVersion === editVersion && canUndo && !draftNode" class="toast-undo"
                  type="button" @pointerdown.prevent @click="undoToast">立即撤销</button>
              </div>
            </Transition>
          </div>
        </MermaidPreview>
      </div>
    </main>
  </div>
</template>
