<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, ref, shallowRef } from 'vue'
import { unzipSync } from 'fflate'
import {
  ArrowUp, Box, ChartGantt, Cloud, Copy, File, FileDown, FileText, FileUp, FolderOpen, MessagesSquare,
  Download, Network, Pencil, Plus, RotateCcw, Search, Trash2, Upload, Workflow, X,
} from '@lucide/vue'
import { useWorkDocuments } from '../composables/useWorkDocuments'
import { useDavSync } from '../composables/useDavSync'
import DocumentSync from './DocumentSync.vue'
import { saveBlob } from '../utils/exportDiagram'
import { getThemePreset } from '../data/themePresets'
import DocumentPicker from './DocumentPicker.vue'
import type { ImportMode, LibraryFile } from '../utils/libraryFile'
import { documentTemplates } from '../data/examples'
import {
  MAX_DOCUMENTS, MAX_TITLE_LENGTH, searchDocuments, availableTitle,
  type DocumentContent, type DocumentSort, type WorkDocument,
} from '../utils/workDocuments'

const props = defineProps<{ content: DocumentContent; disabled: boolean }>()
const LibraryTransfer = defineAsyncComponent(() => import('./LibraryTransfer.vue'))
const WebDavPanel = defineAsyncComponent(() => import('./WebDavPanel.vue'))
const DavSyncDialog = defineAsyncComponent(() => import('./DavSyncDialog.vue'))
const offlineUrl = import.meta.env.MODE === 'production'
  ? import.meta.env.BASE_URL + 'mermaid-studio.zip?v=' + new URL(import.meta.url).pathname.split('/').pop() : ''
const preparingOffline = ref(false)
const downloadZip = ref(false)
const emit = defineEmits<{ load: [document: WorkDocument]; saved: [value: boolean]; cleared: [count: number]
  notice: [text: string, type: 'success' | 'error'] }>()
const documents = useWorkDocuments(props, emit)
const { library, active, status, temporary, fileInput, importing, writing, selectDocument, newDocument, duplicate, rename,
  exportDocument, importDocument, exportAll, importAll, importRemote, removeDocument, clearDocuments,
  trashSpace, restoreDocument, emptyTrash, createFromDiagram } = documents
const sync = useDavSync(documents, (text, type) => emit('notice', text, type))
const { connection } = sync
const syncAction = ref<'bind' | 'compare' | 'unlink'>()
defineExpose({ createFromDiagram, save: sync.save })
const normalStatus = computed(() => ['已保存', '正在保存…', '正在读取文档…'].includes(status.value))
const manager = ref<HTMLDialogElement>()
const managerOpen = ref(false)
const prompt = ref<HTMLDialogElement>()
const nameInput = ref<HTMLInputElement>()
// A title change is dispatched on pointer down. Disabling the button that
// triggered the blur would swallow its click before the lock is granted.
const editingTitle = ref(false)
const busy = computed(() => props.disabled || importing.value || (writing.value && !editingTitle.value))
const showTrash = ref(false)
const showDav = ref(false)
const query = ref('')
const sort = ref<DocumentSort>('updatedAt')
const descending = ref(true)
const headers = { title: '文档名称', updatedAt: '最近修改' }
const trash = computed(() => library.value.trash ?? [])
const items = computed(() => showTrash.value ? trash.value : library.value.documents)
const results = computed(() => searchDocuments(items.value, query.value, sort.value, descending.value))
const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', hour12: false })

const templateIcons: Record<string, typeof File> = { blank: File, mindmap: Network, flowchart: Workflow,
  sequence: MessagesSquare, class: Box, gantt: ChartGantt }
const templateId = ref('blank')
const actions = { preview: '查看文档', create: '新建文档', rename: '重命名文档', remove: '移到回收站',
  clear: '清空全部文档', purge: '永久删除', empty: '清空回收站' }
const action = ref<keyof typeof actions>('create')
const submitLabels = { ...actions, create: '创建并打开', rename: '保存', clear: '全部移到回收站' }
const insufficientSpace = computed(() => action.value === 'clear' && library.value.documents.length > trashSpace.value)
const target = ref<WorkDocument>()
const title = ref('')
const needsName = computed(() => action.value === 'create' || action.value === 'rename')
const invalid = ref(false)
const actionError = ref('')
const transfer = shallowRef<'export' | { file: LibraryFile; name: string }>()
const transferError = ref('')
const transferNotice = ref('')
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
  pickingLibrary = all
  fileInput.value?.click()
}
async function readFile(event: Event) {
  const name = (event.target as HTMLInputElement).files?.[0]?.name ?? ''
  transferNotice.value = ''
  const result = await importDocument(event, pickingLibrary)
  pickingLibrary = false
  if (result === true) manager.value?.close()
  else if (result && managerOpen.value) {
    if ('error' in result) transferError.value = result.error
    else showImport(result, name)
  }
}
function showImport(file: LibraryFile, name: string) {
  transferError.value = ''
  transfer.value = { file, name }
}
function downloadAll(includeTrash: boolean) {
  try {
    exportAll(includeTrash)
    if (transfer.value === 'export') transfer.value = undefined
    transferNotice.value = '已生成文档库文件'
  } catch {
    const text = '无法导出文档库，请检查源码大小，必要时单独导出超长文档。'
    transferError.value = text
  }
}
function requestExport() {
  transferError.value = ''
  if (trash.value.length) transfer.value = 'export'
  else downloadAll(false)
}
async function applyImport(mode: ImportMode) {
  if (!transfer.value || transfer.value === 'export' || busy.value) return
  const count = library.value.documents.length
  if (!await importAll(transfer.value.file, mode)) {
    transferError.value = status.value
    return
  }
  transfer.value = undefined
  changeList(false)
  const added = library.value.documents.length - count
  transferNotice.value = mode === 'replace' ? '已替换本地文档' : added ? `已新增 ${added} 份文档` : '合并完成，无新增文档'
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

function changeList(deleted: boolean, remote = false) {
  showTrash.value = deleted
  showDav.value = remote
  transferError.value = ''
  transferNotice.value = ''
  query.value = ''
}

async function openManager(remote = false) {
  changeList(false, remote)
  downloadZip.value = false
  managerOpen.value = true
  await nextTick()
  manager.value?.showModal()
}
function managerClosed() {
  if (manager.value?.open) return
  managerOpen.value = false
  sync.afterManagerClose()
}

async function openDocument(result: ReturnType<typeof selectDocument>) {
  if (await result) manager.value?.close()
}

function sortBy(key: DocumentSort) {
  descending.value = sort.value === key ? !descending.value : key === 'updatedAt'
  sort.value = key
}

function excerpt(code: string) {
  if (!code) return '空白文档'
  const term = query.value.trim()
  const offset = term ? code.toLowerCase().indexOf(term.toLowerCase()) : 0
  const start = Math.max(0, offset - 12)
  return (start ? '…' : '') + code.slice(start, start + 100).replace(/\s+/g, ' ').trim()
}

async function ask(next: keyof typeof actions, document?: WorkDocument) {
  actionError.value = ''
  action.value = next
  target.value = document
  templateId.value = 'blank'
  title.value = document?.title ?? availableTitle(library.value.documents, '未命名文档')
  invalid.value = false
  await nextTick()
  prompt.value?.showModal()
  nameInput.value?.select()
}

async function submitAction() {
  if (busy.value || insufficientSpace.value) return
  if (needsName.value && !title.value.trim()) {
    invalid.value = true
    nameInput.value?.focus()
    return
  }
  const id = target.value?.id
  const count = library.value.documents.length
  function applyAction() {
    switch (action.value) {
      case 'create': return newDocument(title.value, templateId.value)
      case 'clear': return clearDocuments()
      case 'empty': return emptyTrash()
      case 'remove': return id && removeDocument(id)
      case 'purge': return id && emptyTrash(id)
      case 'rename': return id && rename(id, title.value)
      case 'preview': return id && (showTrash.value ? restoreDocument(id) : selectDocument(id))
    }
  }
  if (!await applyAction()) {
    actionError.value = status.value
    return
  }
  if (action.value === 'rename') query.value = ''
  prompt.value?.close()
  if (action.value === 'clear') emit('cleared', count)
  if (action.value === 'preview' || action.value === 'create' || action.value === 'clear') manager.value?.close()
}
</script>

<template>
  <section class="document-bar" aria-label="本地文档" :aria-busy="writing || importing">
    <DocumentPicker :documents="library.documents" :active="active" :disabled="busy"
      @select="selectDocument" @rename="renameActive" />
    <button type="button" class="manage" :disabled="busy" @click="openManager()">
      <FolderOpen :size="16" aria-hidden="true" />管理文档
    </button>
    <button type="button" class="create" :disabled="busy" @click="ask('create')"><Plus :size="16" />新建文档</button>
    <input ref="fileInput" type="file" accept=".json,application/json" hidden
      @change="readFile" @cancel="pickingLibrary = false" />
    <DocumentSync v-if="normalStatus" :sync="sync" :status="status" :disabled="busy"
      @manage="openManager(true)" @show="syncAction = $event" />
    <span v-else role="status" class="save-status notice">{{ status }}
      <button v-if="temporary" type="button" @click="requestExport">导出全部文档</button>
      <button v-else type="button" @click="exportDocument()">导出当前文档</button>
    </span>
    <DavSyncDialog v-if="syncAction" :sync="sync" :action="syncAction"
      @close="syncAction = undefined" @bound="manager?.close()" />

    <dialog ref="manager" class="manager" aria-labelledby="document-manager-title" @close="managerClosed">
      <template v-if="managerOpen">
      <header>
        <FolderOpen :size="21" class="purple" />
        <h3 id="document-manager-title">管理文档</h3>
        <a v-if="offlineUrl" :href="offlineUrl" class="offline" download="Mermaid 图像工坊.zip" :aria-busy="preparingOffline"
          :title="downloadZip ? '未能自动提取 HTML，请下载 ZIP 后解压' : '下载后双击打开，文档请单独导出'" @click="downloadOffline">
          <Download :size="14" />{{ preparingOffline ? '准备离线版…' : downloadZip ? '改用 ZIP 下载' : '下载离线版' }}
        </a>
        <button v-if="showTrash" type="button" class="danger" :disabled="busy || !trash.length" @click="ask('empty')">
          <Trash2 :size="15" />清空回收站
        </button>
        <template v-else-if="!showDav">
          <button type="button" :disabled="busy" @click="chooseFile(false)"><FileUp :size="15" />导入单份文档</button>
          <button type="button" class="primary" :disabled="busy" @click="ask('create')"><Plus :size="16" />新建文档</button>
        </template>
        <form method="dialog"><button class="icon" aria-label="关闭文档管理"><X :size="18" /></button></form>
      </header>
      <div class="filters">
        <div role="group" aria-label="文档范围">
          <button type="button" :aria-pressed="!showTrash && !showDav" @click="changeList(false)">我的文档 <span>{{ library.documents.length }}</span></button>
          <button type="button" :aria-pressed="showTrash" @click="changeList(true)">回收站 <span>{{ trash.length }}</span></button>
          <button type="button" :aria-pressed="showDav" @click="changeList(false, true)"><Cloud :size="15" />WebDAV</button>
        </div>
        <label v-if="!showDav || connection" class="search">
          <Search :size="16" aria-hidden="true" />
          <input v-model="query" type="search" :aria-label="showDav ? '搜索远端文件' : '搜索文档名称或源码'"
            :placeholder="showDav ? '搜索远端文件' : '搜索文档名称或源码'" autofocus />
        </label>
      </div>
      <WebDavPanel v-if="showDav" v-model:connection="connection" :library="library" :disabled="busy" :sync="sync"
        :status="status" :query="query" :import-document="importRemote" @archive="showImport" @clear="query = ''"
        :can-link="!temporary && normalStatus" @bind="syncAction = 'bind'" @opened="manager?.close()" />
      <template v-else>
      <div class="document-list">
        <table v-if="results.length">
          <caption class="visually-hidden">{{ showTrash ? '回收站' : '我的文档' }}</caption>
          <thead>
            <tr>
              <th v-for="(label, key) in headers" :key="key" scope="col"
                :aria-sort="sort === key ? (descending ? 'descending' : 'ascending') : undefined">
                <button type="button" aria-description="可排序" @click="sortBy(key)">
                  {{ label }}<ArrowUp :size="13" aria-hidden="true" />
                </button>
              </th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="doc in results" :key="doc.id" :aria-current="doc.id === library.activeId ? 'true' : undefined">
              <td>
                <div class="doc-info">
                  <Cloud v-if="doc.sync" :size="20" :aria-label="doc.sync.dirty ? '待同步' : '已关联 WebDAV'" />
                  <FileText v-else :size="20" aria-hidden="true" />
                  <div>
                    <div class="doc-name">
                      <button type="button" :title="'查看文档 · ' + doc.title" @click="ask('preview', doc)">{{ doc.title }}</button>
                      <span v-if="doc.id === library.activeId">当前</span>
                    </div>
                    <small>{{ excerpt(doc.code) }}</small>
                  </div>
                </div>
              </td>
              <td><time :datetime="doc.updatedAt">{{ time.format(new Date(doc.updatedAt)) }}</time></td>
              <td>
                <div class="row-actions">
                  <button v-if="showTrash" type="button" class="purple" :disabled="busy"
                    @click="openDocument(restoreDocument(doc.id))"><RotateCcw :size="14" />恢复</button>
                  <template v-else>
                    <button type="button" class="purple" :disabled="busy" @click="openDocument(selectDocument(doc.id))">打开</button>
                    <button type="button" :disabled="busy" @click="ask('rename', doc)"><Pencil :size="13" />重命名</button>
                    <button type="button" :disabled="busy" @click="openDocument(duplicate(doc.id))"><Copy :size="13" />复制</button>
                  </template>
                  <button type="button" @click="exportDocument(doc.id)"><FileDown :size="14" />导出</button>
                  <button type="button" class="danger" :disabled="busy" @click="ask(showTrash ? 'purge' : 'remove', doc)">
                    <Trash2 :size="14" />{{ showTrash ? '永久删除' : '删除' }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else class="empty-list">
          <component :is="query.trim() ? Search : Trash2" :size="28" aria-hidden="true" />
          <strong>{{ query.trim() ? '没有找到匹配的文档' : '回收站为空' }}</strong>
          <button v-if="query.trim()" type="button" @click="query = ''">清除搜索</button>
        </div>
      </div>
      <footer>
        <button v-if="!showTrash" type="button" class="danger clear-all" :disabled="busy" @click="ask('clear')">
          <Trash2 :size="15" aria-hidden="true" />清空全部文档
        </button>
        <div v-if="!showTrash" class="transfers">
          <button type="button" :disabled="busy" @click="requestExport"><Download :size="15" />导出全部文档</button>
          <button type="button" :disabled="busy" @click="chooseFile(true)"><Upload :size="15" />导入全部文档</button>
        </div>
        <span class="count">{{ query.trim() ? '找到 ' + results.length + ' 份 · ' : '' }}已用 {{ items.length }} / {{ MAX_DOCUMENTS }} 份</span>
        <span v-if="transferError && !transfer" role="alert" class="danger">{{ transferError }}</span>
        <span v-else role="status">{{ normalStatus && transferNotice ? transferNotice : status }}</span>
        <span class="visually-hidden">按{{ headers[sort] }}{{ descending ? '降序' : '升序' }}</span>
      </footer>
      </template>
      </template>
    </dialog>

    <LibraryTransfer v-if="transfer" :incoming="transfer === 'export' ? undefined : transfer"
      :library="library" :busy="busy" :error="transferError" @close="transfer = undefined; transferError = ''"
      @download="downloadAll" @apply="applyImport" />

    <dialog ref="prompt" class="action-dialog" :class="{ 'is-preview': action === 'preview' }" aria-labelledby="document-action-title" @close="!prompt?.open && (target = undefined)">
      <form @submit.prevent="submitAction">
        <h3 id="document-action-title">{{ insufficientSpace ? '回收站空间不足' : actions[action] }}</h3>
        <template v-if="action === 'preview' && target">
          <h4>{{ target.title }}</h4>
          <p class="details">
            {{ time.format(new Date(target.updatedAt)) }} · {{ target.code.length }} 个字符 ·
            {{ getThemePreset(target.settings.theme).name }} · PNG {{ target.settings.pngScale }}× · 留白 {{ target.settings.pngPadding }}px
          </p>
          <pre tabindex="0" aria-label="文档源码">{{ target.code || '空白文档' }}</pre>
        </template>
        <template v-else-if="needsName">
          <label class="name-field">
            文档名称
            <input ref="nameInput" v-model="title" :maxlength="MAX_TITLE_LENGTH" autofocus
              :aria-invalid="invalid" :aria-describedby="invalid ? 'name-error' : undefined" @input="invalid = false" />
          </label>
          <p v-if="invalid" id="name-error" class="danger" role="alert">请输入文档名称。</p>
          <fieldset v-if="action === 'create'">
            <legend>初始内容</legend>
            <label v-for="item in documentTemplates" :key="item.id">
              <input v-model="templateId" type="radio" name="template" :value="item.id" class="visually-hidden" />
              <component :is="templateIcons[item.id]" :size="18" aria-hidden="true" />{{ item.name }}
            </label>
          </fieldset>
        </template>
        <p v-else-if="insufficientSpace">
          需要移入 {{ library.documents.length }} 份文档，回收站还能容纳 {{ trashSpace }} 份。
          请先在回收站腾出 {{ library.documents.length - trashSpace }} 个位置。所有文档都已保留。
        </p>
        <template v-else-if="action === 'clear'">
          <p>将全部 <strong>{{ library.documents.length }} 份文档</strong>移到回收站，并打开一份空白文档。</p>
          <p v-if="query.trim()" class="danger">清空范围也包括当前搜索结果之外的文档。</p>
          <p class="details">你可以随时从回收站恢复。已有的回收站记录会保留。</p>
        </template>
        <p v-else-if="action === 'remove'">将“{{ target?.title }}”移到回收站？以后可以恢复。</p>
        <p v-else-if="action === 'purge'">永久删除“{{ target?.title }}”？删除后无法从回收站恢复。</p>
        <p v-else>永久删除回收站内全部 {{ trash.length }} 份文档？此操作无法撤销。</p>
        <p v-if="(action === 'remove' && target?.sync) || (action === 'clear' && library.documents.some(doc => doc.sync))" class="details">
          移到回收站会解除同步关联，WebDAV 上的文件会保留。
        </p>
        <p v-if="action === 'create' && library.documents.length >= MAX_DOCUMENTS" class="danger" role="alert">
          文档已达 {{ MAX_DOCUMENTS }} 份，请先将不用的文档移到回收站。
        </p>
        <p v-if="actionError" class="danger" role="alert">{{ actionError }}</p>
        <div class="confirm-buttons">
          <button type="button" :autofocus="!needsName" @click="prompt?.close()">{{ action === 'preview' ? '返回列表' : '取消' }}</button>
          <button v-if="action === 'preview' && target" type="button" @click="exportDocument(target.id)">导出文档</button>
          <button v-if="insufficientSpace" type="button" class="primary" @click="prompt?.close(); changeList(true)">查看回收站</button>
          <button v-else-if="action === 'preview'" type="submit" class="primary" :disabled="busy">{{ showTrash ? '恢复并打开' : '打开编辑' }}</button>
          <button v-else type="submit" :class="needsName ? 'primary' : 'destructive'"
            :disabled="busy || (action === 'create' && library.documents.length >= MAX_DOCUMENTS)">
            {{ submitLabels[action] }}
          </button>
        </div>
      </form>
    </dialog>
  </section>
</template>

<style scoped>
.document-bar, button, header, footer, .filters, [role=group], .row-actions, .doc-info, .doc-name, .confirm-buttons {
  display: flex;
  align-items: center;
  gap: 8px;
}
.document-bar { flex: 1; min-width: 0; padding-left: 18px; border-left: 1px solid var(--border); }
button, input {
  min-height: 31px;
  padding: 5px 9px;
  color: var(--text-secondary);
  border: 1px solid var(--border-strong);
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
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--surface);
  box-shadow: 0 24px 80px #161c4230;
  font-size: 13px;
}
dialog::backdrop { background: rgb(19 24 49 / 44%); }
.manager { width: min(950px, 94vw); max-height: calc(100dvh - 100px); }
.manager[open] { display: flex; flex-direction: column; }
header { padding: 20px 22px 12px; }
h3 { margin: 0 auto 0 0; font-size: 18px; }
dialog button { min-height: 34px; padding-inline: 12px; font-weight: 600; }
.icon { width: 34px; border: none; padding: 0; }
.purple, .doc-info > svg { color: var(--primary-strong); }
.danger { color: #b82942; }
button.danger:hover:not(:disabled) { color: #ab1a35; background: #fff0f3; border-color: #f7c8d1; }
button.primary { color: white; border-color: var(--primary-strong); background: var(--primary-strong); }
button.primary:hover:not(:disabled) { color: white; background: #423eba; }
button.destructive { color: white; border-color: #ba2540; background: #ba2540; }
button.destructive:hover:not(:disabled) { color: white; background: #981431; }
.filters, footer { justify-content: space-between; padding: 8px 22px 16px; }
[role=group] { gap: 3px; padding: 3px; border-radius: 9px; background: var(--surface-hover); }
[role=group] button { border-color: transparent; min-height: 30px; background: transparent; }
[role=group] button[aria-pressed=true] { color: var(--primary-strong); background: white; box-shadow: 0 1px 4px #28325221; }
[role=group] span { font-size: 11px; font-variant-numeric: tabular-nums; }
.search { position: relative; }
.search svg { position: absolute; inset: 10px auto auto 11px; color: var(--text-muted); }
.search input { width: 275px; height: 36px; padding-left: 34px; font-size: 13px; }
.document-list { min-height: 204px; overflow: auto; overscroll-behavior: contain; border-block: 1px solid var(--border); }
table { table-layout: fixed; width: 100%; border-spacing: 0; text-align: left; }
thead { position: sticky; top: 0; background: var(--surface-soft); }
th { color: var(--text-faint); font-size: 12px; font-weight: 600; }
th:nth-child(2) { width: 178px; }
th:last-child { width: 346px; padding-right: 24px; text-align: right; }
th button { padding: 0; justify-content: flex-start; width: 100%; background: transparent; border: 0; color: inherit; }
th button:focus-visible { outline-offset: -2px; }
th svg { opacity: .35; }
th[aria-sort] svg { color: var(--primary-strong); opacity: 1; }
th[aria-sort=descending] svg { rotate: 180deg; }
th:first-child, td:first-child { padding-left: 22px; }
td { padding-block: 13px; padding-right: 14px; }
tr + tr td { border-top: 1px solid var(--border); }
tbody tr:hover { background: #fafaff; }
.doc-info { gap: 12px; }
.doc-info > svg { flex: none; }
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
.row-actions button { padding-inline: 8px; border-color: transparent; background: transparent; }
.empty-list { display: grid; place-content: center; justify-items: center; gap: 10px; min-height: 204px; color: var(--text-faint); }
footer { padding-block: 14px; }
.offline { display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--text-muted); text-decoration: none; margin-right: 8px; }
.offline:hover { color: var(--primary-strong); }
.clear-all { border-color: transparent; padding-inline: 6px; }
.transfers { display: flex; align-items: center; gap: 4px; margin-right: auto; border-left: 1px solid var(--border); padding-left: 10px; }
.transfers button { padding-inline: 9px; color: var(--text-secondary); border-color: transparent; }
.count { border-right: 1px solid var(--border); padding-right: 12px; margin-right: 4px; white-space: nowrap; }
.action-dialog { width: 460px; padding: 24px; }
.action-dialog p { line-height: 1.7; overflow-wrap: anywhere; }
.action-dialog.is-preview { width: 730px; max-height: 90dvh; overflow: auto; }
h4 { margin: 18px 0 0; font-size: 15px; overflow-wrap: anywhere; }
.details { margin: 5px 0 12px; font-size: 12px; color: var(--text-faint); }
pre { max-height: 43dvh; min-height: 128px; overflow: auto; padding: 14px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface-soft); font: 13px/1.7 Menlo, Consolas, monospace; }
.name-field { display: grid; gap: 7px; margin-top: 20px; }
dialog input:focus-visible { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px #5865ff1a; }
.name-field input { height: 38px; font-size: 14px; }
.name-field input[aria-invalid=true] { border-color: #b82942; }
fieldset { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 18px 0 0; padding: 0; border: 0; }
legend { padding: 0; margin-bottom: 8px; }
fieldset label { display: flex; align-items: center; justify-content: center; gap: 7px; flex-direction: column; padding: 18px 4px; border: 1px solid var(--border-strong); border-radius: 8px; cursor: pointer; }
fieldset label:hover { background: var(--surface-soft); border-color: #b3b9e4; }
fieldset label:has(:checked) { border-color: var(--primary); color: var(--primary-strong); background: #f4f3ff; }
fieldset label:has(:focus-visible) { outline: 2px solid var(--primary); outline-offset: 2px; }
.confirm-buttons { justify-content: flex-end; margin-top: 24px; }
</style>
