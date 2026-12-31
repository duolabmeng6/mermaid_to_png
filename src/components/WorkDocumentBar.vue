<script setup lang="ts">
import { isComposingKey } from '../utils/editorInteraction'
import { modifiedAt } from '../utils/documentTime'
import { ExampleGallery } from './studioDialogs'
import { lazyPanel, lazyDialog, useLazyDialog } from '../composables/useLazyDialog'
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { unzipSync } from 'fflate'
import {
  ArrowUp, Box, ChartGantt, Cloud, CloudUpload, Copy, File, FileDown, FileText, FileUp, FolderOpen, MessagesSquare,
  Download, HardDrive, Network, Pencil, Plus, RotateCcw, Search, Settings, Trash2, Upload, Workflow, X, Table2, ImagePlus,
} from '@lucide/vue'
import { davAccount, DavRevisionConflict, suggestCloudCopy } from '../utils/davEndpoint'
import { useListWindow } from '../composables/useListWindow'
import type { WorkDocuments } from '../composables/useWorkDocuments'
import type { DavSync } from '../composables/useDavSync'
import type { SettingsDestination, SettingsEntry } from './SystemSettings.vue'
import FileActions from './FileActions.vue'
import StorageBadge from './StorageBadge.vue'
import DocumentSync from './DocumentSync.vue'
import { saveBlob } from '../utils/exportDiagram'
import { assistantDocumentTitle, suggestedDiagramTitle } from '../utils/diagramTitle'
import { copyTitle, documentTypes, sameDocumentContent } from '../utils/documentImport'
import { documentExcerpt } from '../utils/documentExcerpt'
import { sharingOptions } from '../utils/documentSharing'
import DocumentPicker from './DocumentPicker.vue'
import SourceCanvas from './SourceCanvas.vue'
import type { ImportMode, LibraryFile } from '../utils/libraryFile'
import { documentTemplates } from '../data/examples'
import {
  MAX_TITLE_LENGTH, searchDocuments, availableTitle,
  type DocumentLibrary, type DocumentSort, type WorkDocument,
} from '../utils/workDocuments'

const props = defineProps<{ documents: WorkDocuments; sync: DavSync; disabled: boolean; diagramInvalid: boolean }>()
const DocumentPreview = lazyPanel('文档预览', () => import('./DocumentPreview.vue'))
const DocumentExportDialog = lazyDialog(() => import('./DocumentExportDialog.vue'))
const LibraryTransfer = lazyDialog(() => import('./LibraryTransfer.vue'))
const WebDavPanel = lazyPanel('远端文档面板', () => import('./WebDavPanel.vue'))
const DavSyncDialog = lazyDialog(() => import('./DavSyncDialog.vue'))
const offlineUrl = import.meta.env.MODE === 'production'
  ? import.meta.env.BASE_URL + 'mermaid-studio.zip?v=' + new URL(import.meta.url).pathname.split('/').pop() : ''
const preparingOffline = ref(false)
const downloadZip = ref(false)
const emit = defineEmits<{
  versions: []
  blankCreated: []
  cleared: [count: number]
  screenshot: [file?: File]
  table: [file?: File]
  imported: [message: string]
  settings: [entry: SettingsEntry]
  uploadError: [message: string]
}>()
const { documents, sync } = props
const { listedLibrary: library, active, status, temporary, fileInput, importing, writing, selectDocument, newDocument, duplicate, rename,
  exportDocument, exportReview, importDocument, exportAll, importAll, importRemote, removeDocument, clearDocuments,
  restoreDocument, emptyTrash } = documents
const { connection, canRequest } = sync
const normalStatus = computed(() => ['示例 · 修改后自动保存', '已保存', '正在保存…', '正在读取文档…'].includes(status.value))
const readyForCloud = computed(() => !!connection.value && canRequest.value && !sync.directory.retrying.value)
const destination = computed(() => {
  if (temporary.value || !normalStatus.value) return
  if (connection.value) return connection.value
  const saved = sync.directory.profile.value
  if (saved?.credential && !saved.paused && !sync.directory.expired.value) return saved
})
const choiceLabel = computed(() => readyForCloud.value ? '同时保存至云端' : '联网后保存至云端')
const aiSource = shallowRef<string>()
const preparing = ref(false)
const cloudPrompt = ref<{ id: string; title: string; suggestion?: string }>()
const createInCloud = ref(false)
// Losing connectivity must not silently change a checked box. A new account
// or folder, however, always requires a new choice.
watch([() => destination.value?.base, () => destination.value?.username], () => { createInCloud.value = false })
const syncAction = ref<'bind' | 'compare' | 'unlink' | 'tabs'>()
defineExpose({ importFile: () => chooseFile(false), navigate, askAiCopy })
const picker = ref<InstanceType<typeof DocumentPicker>>()
const { dialog: manager, mounted: managerOpen, show: showManager, closed: managerClosed } = useLazyDialog(sync.afterDialogClose)
const searchField = ref<HTMLInputElement>()
const { dialog: prompt, mounted: promptMounted, show: showPrompt, closed: promptClosed } = useLazyDialog(resetPrompt)
const nameInput = ref<HTMLInputElement>()
// A title change is dispatched on pointer down. Disabling the button that
// triggered the blur would swallow its click before the lock is granted.
const editingTitle = ref(false)
const busy = computed(() => preparing.value || props.disabled || importing.value || (writing.value && !editingTitle.value))
type Scope = 'local' | 'dav' | 'trash'
const scope = ref<Scope>('local')
const showTrash = computed(() => scope.value === 'trash')
const showDav = computed(() => scope.value === 'dav')
const scopeTitle = { local: '本地文档', dav: '远端 WebDAV', trash: '回收站' }
const filters = { all: '全部', local: '仅本地', linked: '已关联' }
const filter = ref<keyof typeof filters>('all')
const subtitle = computed(() => {
  if (showDav.value) return connection.value?.base ?? '连接自己的 WebDAV 文件夹，跨电脑编辑文档'
  if (showTrash.value) return '这里只保留本地删除的文档，恢复后可重新关联到远端。'
  if (temporary.value) return '浏览器禁用了本地存储，请在离开前导出文档。'
  return connection.value ? '保留本地副本，已关联的文档会同步至 WebDAV。' : '文档保存在此浏览器。可导入可编辑 SVG 或 PNG、JSON、Markdown 和 Mermaid 源码。'
})
const query = ref('')
const sort = ref<DocumentSort>('updatedAt')
const descending = ref(true)
const headers = { title: '文档名称', updatedAt: '最近修改' }
const trash = computed(() => library.value.trash ?? [])
const items = computed(() => showTrash.value ? trash.value : library.value.documents)
const ordered = computed(() => searchDocuments(items.value, '', sort.value, descending.value))
const results = computed(() => {
  const list = searchDocuments(ordered.value, query.value)
  return filter.value === 'all' ? list : list.filter(doc => !!doc.sync === (filter.value === 'linked'))
})
const match = computed(() => !busy.value && query.value.trim() && results.value.length === 1 ? results.value[0] : undefined)
const { list, rows, start, padding, reset, reveal, visible } = useListWindow(() => results.value, 70)

const templateIcons: Record<string, typeof File> = { blank: File, mindmap: Network, flowchart: Workflow,
  sequence: MessagesSquare, class: Box, gantt: ChartGantt }
const thumbnailKey = 'mermaid-image-studio:document-thumbnails'
const thumbnails = ref(true)
try {
  thumbnails.value = localStorage.getItem(thumbnailKey) !== 'false'
} catch { /* Keep the default in storage-restricted browsers. */ }
watch(thumbnails, enabled => {
  try { localStorage.setItem(thumbnailKey, String(enabled)) }
  catch { /* The toggle still works for this session. */ }
})
const choosing = ref(false)
const blank = documentTemplates[0]
const picked = shallowRef(blank)
const builtIn = computed(() => documentTemplates.includes(picked.value))
const customTitle = ref(false)
const actions = { match: '这份文档已存在', preview: '查看文档', create: '新建文档', rename: '重命名文档', remove: '移到回收站',
  clear: '清空本地文档', purge: '永久删除', empty: '清空回收站' }
const action = ref<keyof typeof actions>('create')
const submitLabels = { ...actions, create: '创建并打开', rename: '保存', clear: '全部移到回收站' }
const target = ref<WorkDocument>()
const reviewed = shallowRef<DocumentLibrary>()
// Only the name, source and output settings enter a single-document export.
// Keep the reviewed version on screen until the user chooses the new one.
const checking = computed(() => action.value === 'preview' || action.value === 'rename' ? target.value : undefined)
const latest = computed(() => checking.value && items.value.find(doc => doc.id === checking.value?.id))
const stale = computed(() => {
  const seen = checking.value, doc = latest.value
  if (!seen) return !!reviewed.value && reviewed.value !== library.value
  return !doc || doc.title !== seen.title || (action.value === 'preview' && !sameDocumentContent(doc, seen))
})
const title = ref('')
const needsName = computed(() => action.value === 'create' || action.value === 'rename')
const invalid = ref(false)
const actionError = ref('')
const incoming = shallowRef<{ file: WorkDocument; sourceOnly: boolean }>()
const transfer = shallowRef<'export' | { file: LibraryFile; name: string }>()
const transferError = ref('')
const transferNotice = ref<string | { renamed: string }>('')
const feedback = computed(() => normalStatus.value && transferNotice.value || status.value)
watch([query, sort, descending, scope, filter], () => {
  reset()
  transferNotice.value = ''
}, { flush: 'sync' })
let pickingLibrary = false

// CDNs may append analytics scripts to .html responses. Extract the original
// bytes locally so the downloaded page contains only the built application.
async function downloadOffline(event: MouseEvent) {
  if (downloadZip.value) return
  event.preventDefault()
  if (preparingOffline.value) return
  preparingOffline.value = true
  try {
    const response = await fetch(offlineUrl, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(45_000) })
    if (!response.ok) throw new Error()
    const filename = 'mermaid-studio.html'
    const archive = unzipSync(new Uint8Array(await response.arrayBuffer()), {
      filter: item => item.name === filename && item.originalSize <= 16 * 1024 * 1024,
    })
    if (!archive[filename]?.length) throw new Error()
    saveBlob(new Blob([archive[filename].slice()], { type: 'text/html;charset=utf-8' }), 'Mermaid 图像工坊.html')
  } catch { downloadZip.value = true }
  finally { preparingOffline.value = false }
}

function chooseFile(all: boolean) {
  if (!fileInput.value) return
  pickingLibrary = all
  fileInput.value.accept = all ? '.json,application/json' : documentTypes
  fileInput.value.click()
}
function openIntake(kind: 'table' | 'screenshot') {
  prompt.value?.close()
  manager.value?.close()
  if (kind === 'table') emit('table')
  else emit('screenshot')
}
async function readFile(event: Event) {
  const name = (event.target as HTMLInputElement).files?.[0]?.name ?? ''
  transferNotice.value = transferError.value = ''
  const result = await importDocument(event, pickingLibrary)
  pickingLibrary = false
  if (fileInput.value) fileInput.value.accept = documentTypes
  if (!result) return
  if (result === true) {
    manager.value?.close()
    emit('imported', '已导入「' + active.value?.title + '」，保存在本地')
  } else if ('table' in result) {
    manager.value?.close()
    emit('table', result.table)
  } else if ('screenshot' in result) {
    manager.value?.close()
    emit('screenshot', result.screenshot)
  } else if ('matching' in result) {
    incoming.value = { file: result.incoming, sourceOnly: result.sourceOnly }
    await ask('match', result.matching)
  } else if ('error' in result) {
    if (managerOpen.value) transferError.value = result.error
    else emit('uploadError', result.error)
  } else showImport(result, name)
}

async function resolveImport(copy: boolean) {
  if (!incoming.value || !target.value || busy.value) return
  if (!await documents.resolveImport(incoming.value.file, target.value.id, copy, incoming.value.sourceOnly)) {
    actionError.value = normalStatus.value ? '原来的文档已变化，可另存副本或重新导入。' : status.value
    return
  }
  prompt.value?.close()
  manager.value?.close()
  emit('imported', (copy ? '已另存为「' : '已打开已有文档「') + active.value?.title + '」')
}
function showImport(file: LibraryFile, name: string) {
  transferError.value = ''
  transfer.value = { file, name }
}
function downloadAll(includeTrash: boolean, includeWorkflow = false, includeDrafts = false) {
  try {
    exportAll(includeTrash, includeWorkflow, includeDrafts)
    if (transfer.value === 'export') transfer.value = undefined
    transferNotice.value = '已生成文档库文件'
  } catch {
    const text = '无法导出文档库，请检查源码大小，必要时单独导出超长文档。'
    if (!managerOpen.value && !transfer.value) void openManager()
    transferError.value = text
  }
}
async function saveSample() {
  if (!await documents.saveNow()) return
  await nextTick()
  if (document.activeElement === document.body)
    manager.value?.querySelector<HTMLButtonElement>('tr[aria-current] .doc-name button')?.focus()
}
function requestExport() {
  transferError.value = ''
  if (trash.value.length || library.value.documents.some(item => item.links?.length || item.scenarios?.length || item.sopDrafts?.length || sharingOptions(item.code))) transfer.value = 'export'
  else downloadAll(false)
}
async function applyImport(mode: ImportMode) {
  if (!transfer.value || transfer.value === 'export' || busy.value) return
  let message = ''
  if (!await importAll(transfer.value.file, mode, text => { message = text })) {
    transferError.value = status.value
    return
  }
  transfer.value = undefined
  changeList('local')
  transferNotice.value = message
  if (!managerOpen.value) emit('imported', message)
}

async function renameActive(event: Event) {
  const input = event.target as HTMLInputElement
  const title = input.value
  editingTitle.value = true
  try {
    await rename(library.value.activeId, title)
    if (input.value === title) input.value = active.value?.title ?? ''
  } finally { editingTitle.value = false }
}

function changeList(next: Scope) {
  if (next !== 'dav' && library.value.documents.length) DocumentPreview.prepare()
  scope.value = next
  transferError.value = ''
  transferNotice.value = ''
  filter.value = 'all'
  query.value = ''
}

async function openManager(next: Scope = 'local') {
  changeList(next)
  if (manager.value?.open) return
  downloadZip.value = false
  await showManager()
}
function navigate(destination: SettingsDestination) {
  if (destination === 'picker') return picker.value?.showRemote()
  if (destination === 'local' || destination === 'dav') return openManager(destination)
  if (destination === 'export') return requestExport()
  if (destination === 'cloud') {
    if (active.value && !active.value.sync) confirmCloudName(active.value)
    return
  }
  syncAction.value = destination
}

function confirmCloudName(doc: WorkDocument, conflict?: DavRevisionConflict) {
  const suggestion = conflict && suggestCloudCopy(doc.title, conflict.listing ?? sync.directory.entries.value, name => !!sync.byName(name))
  cloudPrompt.value = { id: doc.id, title: doc.title, suggestion }
  syncAction.value = 'bind'
}

function bound(id?: string) {
  if (!id) return manager.value?.close()
  const doc = documents.findDocument(id)
  if (doc?.sync && manager.value?.open && scope.value === 'local') {
    transferNotice.value = '「' + doc.title + '」' + (doc.sync.dirty ? '最新修改待同步' : '已保存至云端')
  }
}

async function saveToCloud(doc = active.value) {
  if (!doc || doc.sync || sync.isBusy(doc.id)) return
  if (!connection.value) return emit('settings', 'cloud')
  if (doc.restoreHint) return confirmCloudName(doc)
  transferError.value = ''
  transferNotice.value = ''
  try {
    if (await sync.bind({ id: doc.id })) bound(doc.id)
  } catch (e) {
    const current = documents.findDocument(doc.id)
    if (!current || !connection.value) return
    const message = e instanceof Error ? e.message : '保存至云端失败，请重试。'
    const inManager = manager.value?.open && scope.value === 'local'
    if (e instanceof DavRevisionConflict && (inManager || doc.id === active.value?.id) &&
        !document.querySelector('dialog[open]:not(.manager)')) {
      confirmCloudName(current, e)
    } else if (inManager) transferError.value = message
    else emit('uploadError', doc.id === active.value?.id ? message : '「' + current.title + '」' + message)
  }
}

async function linkDocument(doc: WorkDocument) {
  if (doc.id !== library.value.activeId && !await selectDocument(doc.id)) return
  if (!connection.value) emit('settings', 'bind')
  else syncAction.value = 'bind'
}
function openMatch(event: KeyboardEvent) {
  const doc = match.value
  if (!doc || event.repeat || isComposingKey(event)) return
  event.preventDefault()
  if (showTrash.value) void ask('preview', doc)
  else void openDocument(selectDocument(doc.id))
}

async function recover(id: string) {
  const ok = await restoreDocument(id)
  if (ok && !active.value?.restoreHint) emit('imported', '文档已恢复到本地')
  return ok
}

async function openDocument(result: ReturnType<typeof selectDocument>) {
  if (await result) manager.value?.close()
}

function sortBy(key: DocumentSort) {
  descending.value = sort.value === key ? !descending.value : key === 'updatedAt'
  sort.value = key
}

const excerpts = computed(() => rows.value.map(doc => documentExcerpt(doc.code, query.value)))

function resetPrompt() {
  reviewed.value = undefined
  target.value = undefined
  aiSource.value = undefined
  incoming.value = undefined
}

function askAiCopy(source: string) {
  if (!destination.value) return false
  void ask('create', undefined, source)
  return true
}

const office = [
  ['请假', '提交请假申请', '主管批准', '人事备案', '通知申请人'],
  ['报销', '提交报销申请', '主管批准', '财务复核', '财务打款'],
  ['退款', '申请退款', '客服审核通过', '原路退款', '通知客户'],
  ['审批', '提交审批材料', '初审通过', '负责人签批', '归档'],
].map(([id, start, check, next, end]) => ({
  id, name: id + '流程图',
  code: `flowchart TD
  A[${start}] --> B{${check}？}
  B -->|是| C[${next}] --> D[${end}]
  B -->|否| E[补充材料] --> A`,
}))
function chooseTemplate(example: typeof office[number]) {
  picked.value = example
  if (!customTitle.value) title.value = availableTitle(library.value.documents, example === blank ? '未命名文档' : example.name)
}
const suggested = computed(() => aiSource.value
  ? availableTitle(library.value.documents, assistantDocumentTitle(aiSource.value))
  : suggestedDiagramTitle(target.value?.code ?? '')?.slice(0, MAX_TITLE_LENGTH))

async function ask(next: keyof typeof actions, document?: WorkDocument, source?: string) {
  aiSource.value = source
  actionError.value = ''
  action.value = next
  reviewed.value = ['clear', 'empty', 'remove', 'purge'].includes(next) ? library.value : undefined
  target.value = document
  picked.value = blank
  customTitle.value = false
  createInCloud.value = next === 'create' && !!destination.value && sync.directory.defaults.value.createInCloud
  title.value = document?.title ?? suggested.value ?? availableTitle(library.value.documents, '未命名文档')
  invalid.value = false
  await showPrompt()
  nameInput.value?.select()
}

function reviewLatest() {
  if (!latest.value) return
  if (action.value === 'rename') {
    if (title.value === target.value?.title) title.value = latest.value.title
    nameInput.value?.focus()
  }
  target.value = latest.value
  actionError.value = ''
}

async function locateRename(id: string, clear = false) {
  if (clear) {
    query.value = ''
    await nextTick()
  }
  const index = results.value.findIndex(doc => doc.id === id)
  if (index < 0) {
    transferNotice.value = clear ? '文档已不在当前列表' : { renamed: id }
    searchField.value?.focus()
    return
  }
  transferNotice.value = '已重命名'
  reveal(index, list.value?.querySelector('thead')?.offsetHeight)
  await nextTick()
  list.value?.querySelector<HTMLButtonElement>(`tr[aria-rowindex="${index + 2}"] .doc-name button`)?.focus()
}

async function submitAction() {
  if (busy.value || stale.value) return
  if (needsName.value && !title.value.trim()) {
    invalid.value = true
    nameInput.value?.focus()
    return
  }
  if (action.value === 'match') return resolveImport(false)
  const source = aiSource.value ?? (builtIn.value ? undefined : picked.value.code)
  let account: string | undefined
  if (action.value === 'create' && createInCloud.value && destination.value) {
    const selected = destination.value
    preparing.value = true
    try {
      account = 'account' in selected ? selected.account : await davAccount(selected)
      if (!prompt.value?.open || !createInCloud.value || !destination.value) return
    } catch {
      actionError.value = '无法确认上传目录，请重新连接，或取消勾选后只存本地。'
      return
    } finally { preparing.value = false }
  }
  const id = target.value?.id
  const count = library.value.documents.length
  function applyAction() {
    switch (action.value) {
      case 'create': return source ? documents.createFromDiagram(source, title.value, { account })
        : newDocument(title.value, picked.value.id, account, !customTitle.value)
      case 'clear': return clearDocuments()
      case 'empty': return emptyTrash()
      case 'remove': return id && removeDocument(id)
      case 'purge': return id && emptyTrash(id)
      case 'rename': return id && rename(id, title.value, target.value?.title)
      case 'preview': return id && (showTrash.value ? recover(id) : selectDocument(id))
    }
  }
  if (!await applyAction()) {
    actionError.value = status.value
    return
  }
  prompt.value?.close()
  transferError.value = ''
  if (action.value === 'rename' && id) return locateRename(id)
  if (action.value === 'remove' || action.value === 'purge' || action.value === 'empty') {
    transferNotice.value = action.value === 'remove' ? '已移到回收站' : action.value === 'purge' ? '已永久删除' : '已清空回收站'
    const control = searchField.value ?? list.value?.querySelector<HTMLButtonElement>('.empty-list button')
    control?.focus()
    return
  }
  if (action.value === 'clear') emit('cleared', count)
  if (action.value === 'preview' || action.value === 'create' || action.value === 'clear') manager.value?.close()
  if (action.value !== 'create') return
  if (!source && picked.value === blank) emit('blankCreated')
  if (account && account === connection.value?.account && readyForCloud.value) void saveToCloud()
  else if (account) emit('imported', '已保存到本地，连接原目录后自动上传')
  else if (source) emit('imported', '已另存为「' + active.value?.title + '」，保存在本地')
}
</script>

<template>
  <section class="document-bar" aria-label="文档工作区" :aria-busy="writing || importing">
    <DocumentPicker ref="picker" :documents="library.documents" :active="active" :disabled="busy" :sync="sync"
      @select="selectDocument" @rename="renameActive" @remote="openManager('dav')" @archive="showImport"
      @connect="emit('settings', 'picker')" />
    <button type="button" class="manage" :disabled="busy" @click="openManager()">
      <FolderOpen :size="16" aria-hidden="true" />管理文档
    </button>
    <button type="button" class="create" :disabled="busy" @click="ask('create')"><Plus :size="16" />新建文档</button>
    <input ref="fileInput" type="file" :accept="documentTypes" hidden
      @change="readFile" @cancel="pickingLibrary = false" />
    <DocumentSync v-if="normalStatus" :sync="sync" :status="status" :disabled="busy" :invalid="diagramInvalid"
      @versions="emit('versions')" @cloud="saveToCloud()" @manage="openManager('dav')" @settings="emit('settings', 'dav')" @show="syncAction = $event" />
    <span v-else role="status" class="save-status notice">{{ status }}
      <button v-if="documents.tabConflict.value" type="button" @click="syncAction = 'tabs'">对比版本</button>
      <button v-if="temporary" type="button" @click="requestExport">导出全部文档</button>
      <button v-else type="button" @click="exportDocument()">导出当前文档</button>
    </span>
    <DavSyncDialog v-if="syncAction" :documents="documents" :sync="sync" @separated="emit('imported', '已保留两个版本，本页已打开独立的本地副本')" :action="syncAction" :cloud="cloudPrompt"
      @close="syncAction = undefined; cloudPrompt = undefined; sync.afterDialogClose()" @bound="bound(cloudPrompt?.id)" />

    <dialog ref="manager" class="manager" aria-labelledby="document-manager-title" @close="managerClosed">
      <template v-if="managerOpen">
        <aside>
          <h3 id="document-manager-title"><FolderOpen :size="20" />管理文档</h3>
          <nav aria-label="文档范围">
            <button type="button" :aria-pressed="scope === 'local'" @click="changeList('local')">
              <HardDrive :size="17" />本地文档<span>{{ library.documents.length }}</span>
            </button>
            <button type="button" :aria-pressed="showDav" @click="changeList('dav')">
              <Cloud :size="17" />远端 WebDAV
              <i v-if="connection && readyForCloud" title="已连接" aria-hidden="true"></i>
            </button>
            <hr />
            <button type="button" :aria-pressed="showTrash" @click="changeList('trash')">
              <Trash2 :size="16" />回收站<span>{{ trash.length }}</span>
            </button>
          </nav>
          <div class="utilities">
            <a v-if="offlineUrl" :href="offlineUrl" download="Mermaid 图像工坊.zip" :aria-busy="preparingOffline"
              :title="downloadZip ? '未能自动提取 HTML，请下载 ZIP 后解压' : '下载后双击打开，文档请单独导出'" @click="downloadOffline">
              <Download :size="15" />{{ preparingOffline ? '准备离线版…' : downloadZip ? '改用 ZIP 下载' : '下载离线版' }}
            </a>
            <button type="button" @click="emit('settings', showDav ? 'dav' : 'local')"><Settings :size="16" />系统设置</button>
          </div>
        </aside>
        <section class="manager-content" :aria-label="scopeTitle[scope]">
          <header>
            <div>
              <h3>{{ scopeTitle[scope] }}</h3>
              <small :title="subtitle">{{ subtitle }}</small>
            </div>
            <button v-if="showTrash" type="button" class="danger" :disabled="busy || !trash.length" @click="ask('empty')">
              <Trash2 :size="15" />清空回收站
            </button>
            <template v-else-if="!showDav">
              <button type="button" :disabled="busy" @click="chooseFile(false)" title="支持可编辑 SVG 或 PNG、JSON 文档、Mermaid（.mmd、.mermaid）和 Markdown（.md、.markdown）">
                <FileUp :size="15" />导入单份文档
              </button>
              <button type="button" class="primary" :disabled="busy" @click="ask('create')"><Plus :size="16" />新建文档</button>
            </template>
            <form method="dialog"><button class="icon" aria-label="关闭文档管理"><X :size="18" /></button></form>
          </header>
          <WebDavPanel v-if="showDav" :library="library" :sample="library.documents.length ? undefined : active" :disabled="busy" :sync="sync"
            :status="status" :import-document="importRemote" @archive="showImport" @settings="emit('settings', 'connect')"
            :can-link="!temporary && normalStatus" @bind="syncAction = 'bind'" @opened="manager?.close()" />
          <template v-else>
            <div v-if="items.length || showTrash" class="filters">
              <label class="search">
                <Search :size="16" aria-hidden="true" />
                <input ref="searchField" v-model="query" type="search" aria-label="搜索文档名称或源码" placeholder="搜索文档名称或源码" autofocus
                  @keydown.enter.exact="openMatch" />
              </label>
              <label class="thumbnail-toggle" title="预览每份文档的第一张图">
                <input v-model="thumbnails" type="checkbox" />显示缩略图
              </label>
              <div v-if="!showTrash" role="group" aria-label="按同步状态筛选">
                <button v-for="(label, key) in filters" :key="key" type="button" :aria-pressed="filter === key"
                  @click="filter = key">{{ label }}</button>
              </div>
            </div>
            <div ref="list" class="document-list">
              <table v-if="results.length" :class="{ connected: connection && !showTrash }" :style="padding" :aria-rowcount="results.length + 1">
                <caption class="visually-hidden">{{ scopeTitle[scope] }}</caption>
                <thead>
                  <tr>
                    <template v-for="(label, key) in headers" :key="key">
                      <th v-if="!showTrash && key === 'updatedAt'" scope="col" class="location-col">保存位置</th>
                      <th scope="col" :class="key" :aria-sort="sort === key ? (descending ? 'descending' : 'ascending') : undefined">
                        <button type="button" aria-description="可排序" @click="sortBy(key)">
                          {{ label }}<ArrowUp :size="13" aria-hidden="true" />
                        </button>
                      </th>
                    </template>
                    <th scope="col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(doc, index) in rows" :key="doc.id" :aria-rowindex="start + index + 2" :aria-current="doc.id === library.activeId ? 'true' : undefined">
                    <td>
                      <div class="doc-info">
                        <button v-if="thumbnails" type="button" class="thumbnail" :aria-label="'预览图表 · ' + doc.title"
                          title="预览图表" @click="ask('preview', doc)">
                          <SourceCanvas v-if="visible(start + index)" class="mini" compact :code="doc.code" :settings="doc.settings" :label="doc.title + '缩略图'" empty="空白" />
                        </button>
                        <span v-else class="document-icon"><FileText :size="17" aria-hidden="true" /></span>
                        <div>
                          <div class="doc-name">
                            <button type="button" :title="'查看文档 · ' + doc.title" @click="ask('preview', doc)">{{ doc.title }}</button>
                            <span v-if="doc.id === library.activeId">当前</span>
                          </div>
                          <small>{{ excerpts[index] }}</small>
                        </div>
                      </div>
                    </td>
                    <td v-if="!showTrash" :title="sync.problem(doc.id)"><StorageBadge :state="sync.stateOf(doc)" compact /></td>
                    <td><time :datetime="doc.updatedAt">{{ modifiedAt(doc.updatedAt) }}</time></td>
                    <td>
                      <div class="row-actions">
                        <button v-if="showTrash" type="button" class="purple" :disabled="busy"
                          @click="openDocument(recover(doc.id))"><RotateCcw :size="14" />恢复</button>
                        <button v-else type="button" class="purple" :disabled="busy" @click="openDocument(selectDocument(doc.id))">打开</button>
                        <button v-if="!showTrash && !doc.sync && connection && !temporary && normalStatus && (!doc.pendingUpload || connection.account === doc.pendingUpload)" type="button"
                          class="row-upload" :disabled="busy || !canRequest || sync.isBusy(doc.id)"
                          :title="sync.problem(doc.id) || '上传这一份文档，后续修改自动同步到 ' + connection.base"
                          @click="saveToCloud(doc)"><CloudUpload :size="14" />{{ sync.isBusy(doc.id) ? '保存中…' : sync.problem(doc.id) ? '重试保存' : doc.restoreHint ? '另存至云端' : '保存至云端' }}</button>
                        <FileActions :name="doc.title">
                          <template v-if="!showTrash">
                            <button v-if="doc.pendingUpload" type="button" :disabled="busy || sync.isBusy(doc.id)"
                              @click="sync.cancelUpload(doc.id)"><X :size="14" />{{ doc.uploadReceipt ? '取消核对，保留两端文件' : '取消待上传' }}</button>
                            <button v-else-if="!doc.sync && !temporary && normalStatus" type="button" :disabled="busy || !canRequest || sync.isBusy(doc.id)"
                              @click="linkDocument(doc)"><Cloud :size="14" />{{ doc.id === library.activeId ? '关联到 WebDAV' : '打开并关联' }}</button>
                            <button v-else-if="doc.sync && doc.id === library.activeId" type="button" @click="emit('settings', 'dav')">
                              <Settings :size="14" />同步设置
                            </button>
                            <button type="button" :disabled="busy" @click="ask('rename', doc)"><Pencil :size="14" />重命名</button>
                            <button type="button" :disabled="busy" @click="openDocument(duplicate(doc.id))"><Copy :size="14" />复制</button>
                          </template>
                          <button type="button" @click="exportDocument(doc.id)"><FileDown :size="14" />导出</button>
                          <hr />
                          <button type="button" class="danger" :disabled="busy" @click="ask(showTrash ? 'purge' : 'remove', doc)">
                            <Trash2 :size="14" />{{ showTrash ? '永久删除' : '删除本地文档' }}
                          </button>
                        </FileActions>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div v-else-if="!showTrash && !items.length" class="empty-list">
                <FileText :size="28" aria-hidden="true" />
                <strong>还没有本地文档</strong>
                <span>{{ library.emptyCanvas ? '开始绘图后自动保存。要保留空白文档，可以先给它起名。' : '首页示例修改后会自动保存，也可以直接保留一份。' }}</span>
                <button v-if="!library.emptyCanvas" type="button" class="primary" :disabled="busy" @click="saveSample">保存示例到本地</button>
                <button v-else-if="trash.length" type="button" class="primary" @click="changeList('trash')">查看回收站</button>
                <button v-else type="button" class="primary" @click="manager?.close()">返回画布</button>
              </div>
              <div v-else class="empty-list">
                <component :is="query.trim() ? Search : Trash2" :size="28" aria-hidden="true" />
                <strong>{{ query.trim() ? '没有找到匹配的文档' : showTrash ? '回收站为空' :
                  filter === 'linked' ? '还没有关联 WebDAV 的文档' : '所有文档都已关联 WebDAV' }}</strong>
                <button v-if="query.trim()" type="button" @click="query = ''">清除搜索</button>
                <button v-else-if="!showTrash" type="button" @click="filter = 'all'">查看全部文档</button>
              </div>
            </div>
            <footer>
              <button v-if="!showTrash" type="button" class="danger clear-all" :disabled="busy || !items.length" @click="ask('clear')">
                <Trash2 :size="15" aria-hidden="true" />清空本地文档
              </button>
              <div v-if="!showTrash" class="transfers">
                <button type="button" :disabled="busy || !items.length" @click="requestExport"><Download :size="15" />导出全部文档</button>
                <button type="button" :disabled="busy" @click="chooseFile(true)"><Upload :size="15" />导入全部文档</button>
              </div>
              <span class="count">{{ query.trim() || filter !== 'all' ? '找到 ' + results.length + ' 份 · ' : '' }}共 {{ items.length }} 份{{ match ? (showTrash ? ' · 回车预览' : ' · 回车打开') : '' }}</span>
              <span v-if="transferError && !transfer" role="alert" class="danger">{{ transferError }}</span>
              <span v-else-if="typeof feedback === 'string'" role="status" :title="feedback">{{ feedback }}</span>
              <span v-else role="status" class="locate">已改名，不再匹配搜索
                <button type="button" @click="locateRename(feedback.renamed, true)">定位文档</button>
              </span>
              <span class="visually-hidden">按{{ headers[sort] }}{{ descending ? '降序' : '升序' }}</span>
            </footer>
          </template>
        </section>
      </template>
    </dialog>

    <DocumentExportDialog v-if="exportReview" :title="exportReview.doc.title" :options="exportReview.options"
      @cancel="exportReview = undefined" @download="documents.confirmExport" />
    <LibraryTransfer v-if="transfer" :incoming="transfer === 'export' ? undefined : transfer"
      :library="library" :busy="busy" :error="transferError" @close="transfer = undefined; transferError = ''"
      @download="downloadAll" @apply="applyImport" />

    <dialog v-if="promptMounted" ref="prompt" class="action-dialog" :class="{ 'is-preview': action === 'preview' }" aria-labelledby="document-action-title" @close="promptClosed">
      <form @submit.prevent="submitAction">
        <h3 id="document-action-title" :class="{ 'visually-hidden': action === 'preview' }">{{ aiSource ? '将 AI 图表另存为新文档' : actions[action] }}</h3>
        <template v-if="action === 'match' && target && incoming">
          <div class="match-details">
            <span class="document-icon"><FileText :size="18" /></span>
            <div><strong>{{ target.title }}</strong>
              <small>{{ modifiedAt(target.updatedAt) }} 更新 · {{ target.sync ? '已关联 WebDAV' : target.uploadReceipt ? '云端待核对' : target.pendingUpload ? '待上传' : '本地文档' }}</small>
            </div>
          </div>
          <p class="details">
            <template v-if="incoming.sourceOnly">两份源码相同{{ target.code !== incoming.file.code ? '，仅换行格式不同' : '' }}。打开已有文档可保留它的出图设置，也可用默认设置另存为「{{ copyTitle(library.documents, incoming.file) }}」。</template>
            <template v-else>导入文件的源码和出图设置与这份文档相同。可直接打开，或另存为「{{ copyTitle(library.documents, incoming.file) }}」。</template>
            副本仅保存在本地。
          </p>
        </template>
        <DocumentPreview v-else-if="action === 'preview' && target" :doc="target"
          :modified="modifiedAt(target.updatedAt)" />
        <template v-else-if="needsName">
          <label class="name-field">
            文档名称
            <input ref="nameInput" v-model="title" :maxlength="MAX_TITLE_LENGTH" autofocus
              :aria-invalid="invalid" :aria-describedby="invalid ? 'name-error' : undefined" @input="invalid = false; customTitle = true" />
          </label>
          <button v-if="suggested && suggested !== title" class="pick-template" type="button" @click="title = suggested; customTitle = true">使用建议名称 · {{ suggested }}</button>
          <p v-if="action === 'rename' && target?.sync" class="details">同步后远端文档内的标题也会更新，文件名保持不变。</p>
          <p v-if="invalid" id="name-error" class="danger" role="alert">请输入文档名称。</p>
          <p v-if="aiSource" class="details">将这张图保存到新文档，原文档保持不变。</p>
          <fieldset v-else-if="action === 'create'">
            <legend>初始内容</legend>
            <label v-for="item in documentTemplates" :key="item.id">
              <input :checked="picked === item" @change="chooseTemplate(item)" type="radio" name="template" :value="item.id" class="visually-hidden" />
              <component :is="templateIcons[item.id]" :size="18" aria-hidden="true" />{{ item.name }}
            </label>
            <div class="office" role="group" aria-label="办公流程">
              <button v-for="item in office" :key="item.id" type="button" class="pick-template"
                :aria-pressed="picked === item" @click="chooseTemplate(item)">{{ item.id }}</button>
            </div>
            <div class="office intake" role="group" aria-label="从其他内容开始">
              <button type="button" class="pick-template" @pointerenter.once="ExampleGallery.prepare" @focus.once="ExampleGallery.prepare" @click="choosing = true">{{ picked ? '更换模板' : '浏览全部模板' }}</button>
              <button type="button" class="pick-template" @click="openIntake('table')"><Table2 :size="15" />表格转流程图</button>
              <button type="button" class="pick-template" @click="openIntake('screenshot')"><ImagePlus :size="15" />截图识别</button>
            </div>
            <span v-if="!builtIn" class="chosen-template">已选模板 · {{ picked.name }}</span>
          </fieldset>
          <p v-if="action === 'create' && !destination" class="details">保存位置 · 当前浏览器。跨电脑编辑可在系统设置中连接 WebDAV。</p>
          <label v-if="action === 'create' && destination" class="cloud-choice">
            <input v-model="createInCloud" type="checkbox" :disabled="busy" :aria-label="choiceLabel" />
            <span>{{ choiceLabel }}<small :title="destination.base">{{ createInCloud
              ? (readyForCloud ? '本地保留副本，自动同步至 ' : '先存本地，仅在重新连接此目录后上传至 ') + destination.base
              : '仅保存在这台设备，联网后不会自动上传。' }}</small></span>
            <Cloud :size="18" />
          </label>
        </template>
        <template v-else-if="action === 'clear'">
          <p>将本地全部 <strong>{{ library.documents.length }} 份文档</strong>移到回收站，并打开一份空白文档。</p>
          <p v-if="query.trim() || filter !== 'all'" class="danger">清空范围也包括当前搜索结果之外的文档，筛选不会缩小清空范围。</p>
          <p class="details">你可以随时从回收站恢复。已有的回收站记录会保留。</p>
        </template>
        <p v-else-if="action === 'remove'">将“{{ target?.title }}”移到回收站？以后可以恢复。</p>
        <p v-else-if="action === 'purge'">永久删除“{{ target?.title }}”？删除后无法从回收站恢复。</p>
        <p v-else>永久删除回收站内全部 {{ trash.length }} 份文档？此操作无法撤销。</p>
        <p v-if="(action === 'remove' && target?.sync) || (action === 'clear' && library.documents.some(doc => doc.sync))" class="details">
          移到回收站会解除同步关联，WebDAV 上的文件会保留。
        </p>
        <p v-if="stale && checking" class="details" role="alert">
          <template v-if="!latest">文档已移出此列表，请返回列表查看。</template>
          <template v-else-if="action === 'preview'">文档已更新。请先查看新版，再导出或打开。</template>
          <template v-else>文档已改名为「{{ latest.title }}」。取消可保留此名称，也可核对后继续改名。</template>
        </p>
        <p v-else-if="stale" class="danger" role="alert">文档库已更新，请取消并重新核对列表。</p>
        <p v-else-if="actionError" class="danger" role="alert">{{ actionError }}</p>
        <div class="confirm-buttons">
          <button type="button" :autofocus="!needsName" @click="prompt?.close()">{{ action === 'preview' ? '返回列表' : '取消' }}</button>
          <button v-if="action === 'preview' && target" type="button" :disabled="stale" @click="exportDocument(target.id)">导出文档</button>
          <template v-if="action === 'match'">
            <button type="button" :disabled="busy" @click="resolveImport(true)">另存副本</button>
            <button type="submit" class="primary" :disabled="busy">打开已有</button>
          </template>
          <button v-else-if="stale && latest" type="button" class="primary" @click="reviewLatest">
            {{ action === 'preview' ? '查看新版' : '核对后继续改名' }}
          </button>
          <button v-else-if="action === 'preview'" type="submit" class="primary" :disabled="busy || stale">{{ showTrash ? '恢复并打开' : '打开编辑' }}</button>
          <button v-else type="submit" :class="needsName ? 'primary' : 'destructive'"
            :disabled="busy || stale">
            {{ action === 'create' && createInCloud ? (readyForCloud ? '创建并同步' : '创建并等待上传') : submitLabels[action] }}
          </button>
        </div>
      </form>
    </dialog>
    <ExampleGallery v-if="choosing" creating @choose="chooseTemplate" @close="choosing = false" />
  </section>
</template>

<style scoped>
.office { grid-column:1/-1; display:flex; gap:6px }
.office button { flex:1 }
.intake button { display:flex; align-items:center; justify-content:center; gap:4px; white-space:nowrap; font-size:13px; }
.chosen-template { grid-column:1/-1; font-size:13px; color:var(--text-secondary) }
.office button[aria-pressed=true] { background:var(--primary-strong); color:white }
.pick-template { grid-column:1/-1; color:var(--primary-strong); background:#eff1ff; padding:8px; border:none; border-radius:8px; cursor:pointer }
.document-bar, button, header, footer, .filters, [role=group], .row-actions, .doc-info, .doc-name, .confirm-buttons {
  display: flex;
  align-items: center;
  gap: 8px;
}
.document-bar { flex: 1; min-width: 0; padding-left: 18px; border-left: var(--line); }
button, input {
  min-height: 31px;
  padding: 5px 9px;
  color: var(--text-secondary);
  border: var(--line-strong);
  border-radius: 7px;
  background: var(--surface);
  font: 500 12px var(--font-sans);
}
button { justify-content: center; gap: 5px; cursor: pointer; white-space: nowrap; }
button:disabled { opacity: .5; cursor: not-allowed; }
button:hover:not(:disabled) { color: var(--primary-strong); background: var(--surface-hover); border-color: transparent; }
.document-bar > button { height: 34px; padding-inline: 11px; font-size: 13px; border-color: transparent; }
.document-bar > .create { color: var(--primary-strong); background: #eeefff; font-weight: 600; }
.document-bar > .create:hover:enabled { background: #e1e4ff; }
.doc-name button, small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.save-status { display: flex; align-items: center; gap: 5px; margin-left: 6px; color: var(--text-faint); font-size: 12px; white-space: nowrap; }
.save-status.notice { position: absolute; inset: 100% 0 auto; justify-content: center; margin: 0; padding: 4px; background: #fff6df; color: #804509; white-space: normal; }

dialog {
  padding: 0;
  white-space: normal;
  overflow: hidden;
  color: var(--text-primary);
  border: var(--line);
  border-radius: 16px;
  background: var(--surface);
  box-shadow: 0 24px 80px #161c4230;
  font-size: 13px;
}
.manager { width: min(1032px, 94vw); height: min(610px, 100dvh - 76px); }
.manager[open] { display: grid; grid-template-columns: 190px minmax(0, 1fr); }
.manager-content, aside { display: flex; flex-direction: column; min-height: 0; }
aside { padding: 24px 13px 16px; background: var(--surface-soft); border-right: var(--line); }
aside h3 { display: flex; align-items: center; gap: 9px; padding-left: 12px; margin-bottom: 31px; font-size: 17px; }
aside h3 svg { color: var(--primary-strong); }
aside button, .utilities a {
  width: 100%; gap: 10px; justify-content: flex-start; padding: 12px; margin-bottom: 5px; text-align: left;
  background: transparent; border: none; border-radius: 9px; font: 550 13px var(--font-sans);
}
aside button[aria-pressed=true] { background: #e9eaff; color: #4845ca; font-weight: 650; }
aside button span, aside button i { margin-left: auto; font-size: 11.5px; font-variant-numeric: tabular-nums; }
aside button i { width: 7px; height: 7px; background: #0e9e76; border-radius: 50%; }
aside hr { border: none; border-top: var(--line); margin: 14px 10px; }
.utilities { margin-top: auto; }
.utilities a { display: flex; align-items: center; color: var(--text-secondary); text-decoration: none; }
.utilities a:hover { background: var(--surface-hover); color: var(--primary-strong); }
header { padding: 20px 22px 12px; }
.manager-content > header > div { flex: 1; min-width: 0; }
header > div > small { margin-top: 4px; font-size: 12px; }

h3 { margin: 0; font-size: 18px; }
dialog button { min-height: 34px; padding-inline: 12px; font-weight: 600; }
.icon { width: 34px; border: none; padding: 0; }
.purple { color: var(--primary-strong); }
.danger { color: #b82942; }
button.danger:hover:not(:disabled) { color: #ab1a35; background: #fff0f3; border-color: #f7c8d1; }
button.primary { color: white; border-color: var(--primary-strong); background: var(--primary-strong); }
button.primary:hover:not(:disabled) { color: white; background: #423eba; }
button.destructive { color: white; border-color: #ba2540; background: #ba2540; }
button.destructive:hover:not(:disabled) { color: white; background: #981431; }
.thumbnail-toggle { display: inline-flex; align-items: center; gap: 7px; padding: 8px; cursor: pointer; color: var(--text-secondary); font-size: 13px; white-space: nowrap; }
.thumbnail-toggle input { width: 16px; height: 16px; margin: 0; accent-color: var(--primary-strong); cursor: pointer; }
.filters, footer { justify-content: space-between; padding: 8px 22px 16px; }
[role=group] { gap: 3px; padding: 3px; border-radius: 9px; background: var(--surface-hover); }
[role=group] button { border-color: transparent; min-height: 30px; background: transparent; }
[role=group] button[aria-pressed=true] { color: var(--primary-strong); background: white; box-shadow: 0 1px 4px #28325221; }
.search { position: relative; }
.search svg { position: absolute; inset: 10px auto auto 11px; color: var(--text-muted); }
.search input { width: 275px; height: 36px; padding-left: 34px; font-size: 13px; }
.document-list { scroll-padding-top: 36px; overflow-anchor: none; flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; border-block: var(--line); }
table { height: calc(36px + var(--list-height)); table-layout: fixed; width: 100%; border-spacing: 0; text-align: left; }
thead { position: sticky; top: 0; background: var(--surface-soft); }
th { height: 36px; color: var(--text-faint); font-size: 12px; font-weight: 600; }
th.location-col { width: 153px; }
th.updatedAt { width: 176px; }
th:last-child { width: 126px; padding-right: 24px; text-align: right; }
table.connected th:last-child { width: 210px; }
th button { padding: 0; justify-content: flex-start; width: 100%; background: transparent; border: 0; color: inherit; }
th button:focus-visible { outline-offset: -2px; }
th svg { opacity: .35; }
th[aria-sort] svg { color: var(--primary-strong); opacity: 1; }
th[aria-sort=descending] svg { rotate: 180deg; }
th:first-child, td:first-child { padding-left: 22px; }
tbody::before, tbody::after { display: table-row; content: ''; height: var(--before); }
tbody::after { height: var(--after); }
td { height: var(--row-height); padding-block: 0; padding-right: 14px; }
tr + tr td { border-top: var(--line); }
tbody tr:hover { background: #fafaff; }
tbody tr:has(.doc-name button:focus) { background: #eeedff; }
.doc-info .thumbnail { flex: none; width: 68px; height: 46px; padding: 0; border: 0; border-radius: 10px; cursor: zoom-in; }
.thumbnail .mini { padding: 2px; font-size: 11px; overflow: hidden; }
.thumbnail:hover .mini, .thumbnail:focus-visible .mini { border-color: var(--primary-strong); background: #635bff09; }
.doc-info { gap: 12px; }
.document-icon { display: flex; flex: none; padding: 9px; color: var(--primary-strong); background: #f0f1ff; border-radius: 10px; }
.doc-info > div { min-width: 0; }
.doc-name button {
  display: block;
  min-height: 24px;
  padding: 0 1px;
  border: 0;
  color: var(--text-primary);
  text-align: left;
  font-size: 13px;
}
.doc-name button:hover:not(:disabled) { background: transparent; text-decoration: underline; }
.doc-name span { flex: none; padding: 2px 6px; color: #514abe; border-radius: 5px; background: #eeedff; font-size: 11px; }
small { display: block; margin-top: 4px; font-size: 11.5px; color: var(--text-faint); }
time, footer { color: var(--text-faint); font-size: 12px; }
.row-actions { justify-content: flex-end; gap: 2px; }
.row-actions > button { padding-inline: 8px; border-color: transparent; background: transparent; }
.row-actions > .row-upload { color: var(--primary-strong); background: #f0f1ff; min-height: 30px; }
.row-actions > .row-upload:hover:enabled { background: #e2e5ff; }
.cloud-choice {
  display: flex; align-items: center; gap: 10px; margin-top: 18px; padding: 12px 13px;
  background: var(--surface-soft); border: var(--line); border-radius: 10px;
  color: var(--text-primary); font-size: 13px; font-weight: 600; cursor: pointer;
}
.cloud-choice:has(:checked) { border-color: #b4b6fa; background: #f4f4ff; }
.cloud-choice input { min-height: 0; flex: none; margin: 0; width: 16px; height: 16px; accent-color: var(--primary-strong); }
.cloud-choice span { min-width: 0; flex: 1; }
.cloud-choice small { display: block; font-size: 12px; font-weight: 400; color: var(--text-muted); }
.cloud-choice svg { color: var(--primary-strong); flex: none; }
.empty-list { height: 100%; display: grid; place-content: center; justify-items: center; gap: 10px; min-height: 204px; color: var(--text-faint); }
footer { padding-block: 13px; font-size: 11.5px; gap: 6px; }
.locate { display: flex; align-items: center; gap: 8px; }
.locate button { color: var(--primary-strong); }
footer :is([role=status], [role=alert]) { white-space: normal; overflow-wrap: anywhere; }
.clear-all { border-color: transparent; padding-inline: 3px; }
.transfers { display: flex; align-items: center; gap: 4px; margin-right: auto; border-left: var(--line); padding-left: 10px; }
.transfers button { padding-inline: 5px; color: var(--text-secondary); border-color: transparent; }
.count { border-right: var(--line); padding-right: 12px; margin-right: 4px; white-space: nowrap; }
.action-dialog { width: 460px; padding: 24px; }
.action-dialog p { line-height: 1.7; overflow-wrap: anywhere; }
.match-details { display: flex; gap: 12px; align-items: center; padding: 14px; margin: 14px 0 10px; border-radius: 12px; background: var(--surface-soft); }
.match-details strong { display: block; overflow-wrap: anywhere; }
.match-details small { display: block; margin-top: 4px; color: var(--text-muted); }
.match-details + .details { text-wrap: pretty; }
.action-dialog.is-preview { width: min(900px, 90vw); max-height: 90dvh; overflow: auto; }
.details { margin: 5px 0 12px; font-size: 12px; color: var(--text-faint); }
.name-field { display: grid; gap: 7px; margin-top: 20px; }
dialog input:focus-visible { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px #5865ff1a; }
.name-field input { height: 38px; font-size: 14px; }
.name-field input[aria-invalid=true] { border-color: #b82942; }
fieldset { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 18px 0 0; padding: 0; border: 0; }
legend { padding: 0; margin-bottom: 8px; }
fieldset label { display: flex; align-items: center; justify-content: center; gap: 7px; flex-direction: column; padding: 18px 4px; border: var(--line-strong); border-radius: 8px; cursor: pointer; }
fieldset label:hover { background: var(--surface-soft); border-color: #b3b9e4; }
fieldset label:has(:checked) { border-color: var(--primary); color: var(--primary-strong); background: #f4f3ff; }
fieldset label:has(:focus-visible) { outline: 2px solid var(--primary); outline-offset: 2px; }
.confirm-buttons { justify-content: flex-end; margin-top: 24px; }
</style>
