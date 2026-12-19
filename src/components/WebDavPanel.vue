<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue'
import {
  CheckCircle2, Cloud, CloudUpload, Download, FileJson, Files, FolderOpen, LoaderCircle, RefreshCw, Trash2, X,
} from '@lucide/vue'
import { changeDav, createDav, davSession, isLibraryName, listDav, readDav, remoteName,
  type DavConnection, type DavSession, type DavEntry, type DavFile } from '../utils/webDav'
import type { DavSync } from '../composables/useDavSync'
import { DOCUMENT_EXTENSION, LIBRARY_EXTENSION, libraryFileName, serializeLibraryFile, type LibraryFile } from '../utils/libraryFile'
import { serializeWorkDocument, type DocumentLibrary, type WorkDocument } from '../utils/workDocuments'
import StudioSelect from './StudioSelect.vue'
import { saveBlob } from '../utils/exportDiagram'

const props = defineProps<{
  library: DocumentLibrary
  query: string
  status: string
  disabled: boolean
  sync: DavSync
  canLink: boolean
  importDocument: (document: WorkDocument) => boolean | undefined | Promise<boolean | undefined>
}>()
const connection = defineModel<DavSession>('connection')
const emit = defineEmits<{ archive: [file: LibraryFile, name: string]; opened: []; clear: []; bind: [] }>()
const { byName, link, busy } = props.sync
const addressKey = 'mermaid-image-studio:webdav:v1'
const login = reactive<DavConnection>({ base: '', username: '', password: '' })
const remember = ref(false)
const origin = window.location.protocol === 'file:' ? 'null' : window.location.origin
const entries = shallowRef<DavEntry[]>([])
const filtered = computed(() => entries.value.filter(e => e.name.toLowerCase().includes(props.query.toLowerCase().trim())))
const pending = ref(false)
const error = ref('')
const notice = ref('')
const dialog = ref<HTMLDialogElement>()
const selected = shallowRef<DavFile>()
const labels = { upload: '上传备份', view: '查看远端文件', update: '更新远端文件', remove: '删除远端文件' }
const action = ref<keyof typeof labels>('upload')
const uploading = computed(() => action.value === 'upload' || action.value === 'update')
const isLibrary = ref(false)
const withTrash = ref(false)
const localId = ref('')
const documentOptions = computed(() => props.library.documents.map((doc, i) => ({
  value: doc.id, label: (i + 1) + '. ' + doc.title + (doc.id === props.library.activeId ? '（当前）' : ''), icon: FileJson,
})))
const localDoc = computed(() => props.library.documents.find(item => item.id === localId.value))
const name = ref('')
const extension = computed(() => isLibrary.value ? LIBRARY_EXTENSION : DOCUMENT_EXTENSION)
const blocked = computed(() => pending.value || props.disabled)
const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', hour12: false })
let current: AbortController | undefined

function displayName(file: DavEntry) {
  return file.name.slice(0, -(isLibraryName(file.name) ? LIBRARY_EXTENSION : DOCUMENT_EXTENSION).length)
}
function describeSize(size: number | null) {
  return size === null ? '' : size < 1024 ? size + ' B' : (size / 1024).toFixed(1) + ' KB'
}
function suggestName() {
  name.value = isLibrary.value ? libraryFileName() : (localDoc.value?.title ?? '').replace(/[\\/:*?"<>|%\u0000-\u001f]/g, '-')
}
async function run<T>(task: (signal: AbortSignal) => Promise<T>) {
  if (blocked.value) return
  pending.value = true
  error.value = notice.value = ''
  current = new AbortController()
  const { signal } = current
  try { return await task(signal) }
  catch (e) { if (!signal.aborted) error.value = e instanceof Error ? e.message : '操作失败，请重试。' }
  finally {
    current = undefined
    pending.value = false
  }
}
function refresh() {
  return run(async signal => {
    const connecting = !connection.value
    const next = connection.value ?? await davSession(login)
    const result = await listDav(next, signal)
    if (signal.aborted) return
    if (connecting) {
      try {
        if (remember.value) localStorage.setItem(addressKey, JSON.stringify({ base: next.base, username: next.username }))
        else localStorage.removeItem(addressKey)
      } catch { notice.value = '已连接，浏览器未能保存地址。' }
      login.password = ''
      connection.value = next
    }
    entries.value = result
  })
}
function openRemote(item: DavEntry) {
  void run(async signal => {
    await props.sync.openRemote(item.name, signal)
    if (!signal.aborted) emit('opened')
  })
}
function disconnect() {
  connection.value = undefined
  entries.value = []
  login.password = ''
  error.value = notice.value = ''
  emit('clear')
}
function forgetAddress() {
  if (remember.value) return
  try { localStorage.removeItem(addressKey) }
  catch { error.value = '无法清除已记住的地址，请检查浏览器存储权限。' }
}
async function show(next: keyof typeof labels, file?: DavFile) {
  error.value = notice.value = ''
  selected.value = file
  action.value = next
  isLibrary.value = file?.kind === 'library'
  withTrash.value = false
  localId.value = props.library.activeId
  suggestName()
  await nextTick()
  dialog.value?.showModal()
}
async function inspect(item: DavEntry, next: 'view' | 'update' | 'remove') {
  const preview = await run(async signal => {
    const file = await readDav(connection.value!, item, signal)
    if (signal.aborted) return
    if (next !== 'view' && !file.entry.etag) {
      throw new Error('服务器未提供强 ETag，无法核对文件版本。可查看、下载或另存为新文件。')
    }
    return file
  })
  if (preview) await show(next, preview)
}
function submit() {
  const remote = connection.value
  if (!remote || action.value === 'view') return
  void run(async signal => {
    const remove = action.value === 'remove'
    const source = remove ? null : isLibrary.value
      ? serializeLibraryFile(props.library, withTrash.value) : serializeWorkDocument(localDoc.value!)
    if (action.value === 'upload') await createDav(remote, remoteName(name.value, isLibrary.value), source!, signal)
    else await changeDav(remote, selected.value!, source, signal)
    if (signal.aborted) return
    notice.value = remove ? '已删除远端文件，本地文档不变。' : action.value === 'upload' ? '已上传到 WebDAV。' : '远端文件已更新。'
    dialog.value?.close()
    emit('clear')
    try { entries.value = await listDav(remote, signal) }
    catch { if (!signal.aborted) error.value = '操作已完成，但列表刷新失败，请重新刷新。' }
  })
}
function download(file: DavFile) {
  saveBlob(new Blob([file.source], { type: 'application/json' }), file.entry.name)
}
async function importFile(file: DavFile) {
  if (file.kind === 'library') {
    dialog.value?.close()
    emit('archive', file.file, file.entry.name)
  } else if (await props.importDocument(file.document)) {
    dialog.value?.close()
    emit('opened')
  } else error.value = props.status
}
function close() {
  if (!blocked.value) dialog.value?.close()
}
function cleanupDialog() {
  if (dialog.value?.open) return
  selected.value = undefined
  error.value = ''
}
onMounted(() => {
  try {
    const saved = JSON.parse(localStorage.getItem(addressKey) ?? 'null')
    if (typeof saved?.base === 'string' && typeof saved?.username === 'string') {
      login.base = saved.base
      login.username = saved.username
      remember.value = true
    }
  } catch { /* Connection doesn't require browser storage. */ }
  if (connection.value) {
    login.base = connection.value.base
    login.username = connection.value.username
    void refresh()
  }
})
onBeforeUnmount(() => current?.abort())
</script>

<template>
  <section class="dav-panel" aria-label="WebDAV 文件" :aria-busy="pending">
    <div v-if="!connection" class="connect">
      <div class="intro">
        <div class="symbol"><Cloud :size="24" /></div>
        <h4>连接 WebDAV 文件夹</h4>
        <p>关联文档后，可在另一台电脑打开编辑。重新连接会检查已关联的文档，开启自动上传的待同步修改会继续上传。</p>
        <details>
          <summary>服务器需要哪些设置？</summary>
          <p v-if="origin === 'null'">本地文件的来源通常是 null。建议使用可信的同源网页或本机静态服务，不要对外放开 null 来源。</p>
          <p v-else>跨域时请允许来源 {{ origin }}，并允许 OPTIONS 预检。</p>
          <p>允许 PROPFIND、GET、PUT、DELETE 及 Authorization、Depth、Content-Type、If-Match、If-None-Match 请求头。更新和删除需要强 ETag，请向浏览器公开 ETag 响应头。</p>
        </details>
      </div>
      <form class="login" @submit.prevent="refresh">
        <label>WebDAV 文件夹地址
          <input v-model="login.base" type="url" required autocomplete="off" spellcheck="false" :disabled="pending"
            placeholder="https://example.com/dav/mermaid/" @input="login.password = ''" />
        </label>
        <div class="pair">
          <label>用户名<input v-model="login.username" autocomplete="off" placeholder="匿名访问可留空" :disabled="pending" @input="login.password = ''" /></label>
          <label>应用密码<input v-model="login.password" type="password" autocomplete="off" :disabled="pending" placeholder="仅在本页使用" /></label>
        </div>
        <div class="login-end">
          <label class="check"><input v-model="remember" type="checkbox" :disabled="pending" @change="forgetAddress" />记住地址和用户名</label>
          <button type="submit" class="primary" :disabled="blocked || !login.base.trim()">
            <LoaderCircle v-if="pending" class="spinning" :size="15" />{{ pending ? '正在连接…' : '连接 WebDAV' }}
          </button>
        </div>
      </form>
    </div>
    <template v-else>
      <div class="dav-bar">
        <CheckCircle2 :size="15" class="ok" />
        <span :title="connection.base">{{ connection.base }}</span>
        <button type="button" class="quiet" :disabled="pending" @click="disconnect">断开连接</button>
        <button type="button" :disabled="blocked" @click="refresh"><RefreshCw :size="14" :class="{ spinning: pending }" />刷新</button>
        <button type="button" :disabled="blocked" @click="show('upload')"><CloudUpload :size="15" />上传备份</button>
        <button v-if="!link && canLink" type="button" class="primary" :disabled="blocked || busy" @click="emit('bind')">
          <Cloud :size="15" />关联当前文档
        </button>
      </div>
      <div class="remote-list">
        <div v-if="!filtered.length" class="empty">
          <FolderOpen :size="28" />
          <strong>{{ pending ? '正在读取目录…' : query.trim() ? '没有匹配的远端文件' : '这里还没有工坊文档' }}</strong>
          <small>只显示此目录内的工坊文档和文档库 JSON 文件。</small>
        </div>
        <div v-for="item in filtered" :key="item.name" class="remote-row">
          <component :is="isLibraryName(item.name) ? Files : FileJson" :size="20" />
          <div class="remote-name">
            <button type="button" class="quiet" :title="item.name" :disabled="blocked" @click="inspect(item, 'view')">{{ displayName(item) }}</button>
            <small>{{ isLibraryName(item.name) ? '文档库备份' : byName(item.name) ? '已关联本机' : '单份文档' }}{{ item.size === null ? '' : ' · ' + describeSize(item.size) }}</small>
          </div>
          <time>{{ item.modified === null ? '—' : time.format(new Date(item.modified)) }}</time>
          <button v-if="!isLibraryName(item.name) && canLink" type="button" class="quiet accent" :disabled="blocked" @click="openRemote(item)">
            {{ byName(item.name) ? '继续编辑' : '打开编辑' }}
          </button>
          <button type="button" class="quiet" :disabled="blocked" @click="inspect(item, 'view')">查看</button>
          <template v-if="!byName(item.name)">
            <button type="button" class="quiet" :disabled="blocked" @click="inspect(item, 'update')">更新</button>
            <button type="button" class="quiet red" :disabled="blocked" @click="inspect(item, 'remove')"><Trash2 :size="14" />删除</button>
          </template>
        </div>
      </div>
      <div class="hint">{{ filtered.length }} 份远端文件 ·
        {{ canLink ? '打开编辑后，按 Ctrl / ⌘ + S 同步。可在顶部保存状态中开启自动上传或解除关联。' : '本地存储不可用，暂时只能手动传输文件。' }}
      </div>
    </template>
    <p v-if="notice" role="status" class="notice">{{ notice }}</p>
    <p v-if="error && !dialog?.open" class="error" role="alert">{{ error }}</p>
    <dialog ref="dialog" class="dav-dialog" aria-labelledby="dav-title" @cancel="blocked && $event.preventDefault()"
      @close="cleanupDialog">
      <form @submit.prevent="submit">
        <header>
          <h4 id="dav-title">{{ labels[action] }}</h4>
          <button type="button" class="quiet" aria-label="关闭远端文件" :disabled="blocked" @click="close"><X :size="17" /></button>
        </header>
        <div class="target" :title="connection?.base">
          <Cloud :size="16" />
          <span>{{ connection?.base }}{{ selected?.entry.name }}</span>
        </div>
        <template v-if="uploading">
          <div v-if="action === 'upload'" class="choice" role="group" aria-label="上传范围">
            <button v-for="all in [false, true]" :key="String(all)" type="button" :aria-pressed="isLibrary === all"
              :disabled="blocked" @click="isLibrary = all; suggestName()">{{ all ? '全部文档' : '单份文档' }}</button>
          </div>
          <template v-if="isLibrary">
            <p>包含全部 {{ library.documents.length }} 份文档及出图设置，不含 AI 或 WebDAV 配置。</p>
            <label v-if="library.trash?.length" class="check">
              <input v-model="withTrash" type="checkbox" :disabled="blocked" />同时上传回收站中的 {{ library.trash.length }} 份文档
            </label>
          </template>
          <div v-else class="document-source"><span>选择本地文档</span>
            <StudioSelect v-model="localId" label="选择本地文档" :disabled="blocked" :options="documentOptions"
              @update:model-value="suggestName" />
          </div>
          <p v-if="action === 'upload'" class="backup-note">备份只保存当前版本，不会建立同步关联。</p>
          <label v-if="action === 'upload'">远端文件名
            <span class="file-name">
              <input v-model="name" aria-label="远端文件名" :disabled="blocked" required maxlength="80" /><small>{{ extension }}</small>
            </span>
          </label>
          <p v-else class="warning">确认用上方本地内容覆盖远端文件？
            <template v-if="selected?.kind === 'library'">远端原有的 {{ selected.file.library.documents.length }} 份文档及回收站内容将被替换。</template>
            <template v-else>远端原有的「{{ selected?.document.title }}」将被替换。</template>
          </p>
        </template>
        <template v-else-if="selected">
          <h5 v-if="selected.kind === 'library'">文档库 · {{ selected.file.library.documents.length }} 份文档 · 回收站 {{ selected.file.library.trash?.length ?? 0 }} 份</h5>
          <h5 v-else>{{ selected.document.title }}</h5>
          <pre v-if="selected.kind === 'document'" tabindex="0">{{ selected.document.code.slice(0, 3000) || '空白文档' }}{{ selected.document.code.length > 3000 ? '…' : '' }}</pre>
          <ul v-else><li v-for="doc in selected.file.library.documents" :key="doc.id">{{ doc.title }}</li></ul>
          <p v-if="action === 'remove'" class="warning">确认删除此远端文件？它不会进入本地回收站，本地文档不受影响。</p>
        </template>
        <p v-if="error && dialog?.open" class="error" role="alert">{{ error }}</p>
        <footer>
          <button type="button" autofocus :disabled="blocked" @click="close">{{ action === 'view' ? '返回' : '取消' }}</button>
          <template v-if="action === 'view' && selected">
            <button type="button" :disabled="blocked" @click="download(selected)"><Download :size="14" />下载文件</button>
            <button type="button" class="primary" :disabled="blocked" @click="importFile(selected)">
              {{ selected.kind === 'library' ? '导入全部文档' : '导入为新文档' }}
            </button>
          </template>
          <button v-else type="submit" :class="action === 'remove' ? 'destructive' : 'primary'" :disabled="blocked">
            {{ pending ? '正在处理…' : action === 'remove' ? '确认删除' : action === 'update' ? '确认更新' : '上传' }}
          </button>
        </footer>
      </form>
    </dialog>
  </section>
</template>

<style scoped>
.dav-panel { min-height: 0; overflow: auto; overscroll-behavior: contain; border-top: 1px solid var(--border); }
.connect { padding: 32px 36px; display: grid; grid-template-columns: 315px 1fr; gap: 36px; align-items: center; }
.intro { padding: 22px; background: linear-gradient(120deg, #f4f5ff, #f5faff); border-radius: 14px; }
.symbol { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 13px; color: var(--primary-strong); background: white; box-shadow: 0 2px 7px #5250cb16; margin: 0 0 13px; }
h4, h5 { margin: 0; font-size: 16px; overflow-wrap: anywhere; }
p, details, small, time, .hint { color: var(--text-muted); font-size: 12px; line-height: 1.65; overflow-wrap: anywhere; margin: 0; }
.intro p, .intro details { margin-top: 9px; }
summary { color: var(--primary-strong); cursor: pointer; font-weight: 550; }
form, form > label, .pair label, .document-source { display: grid; min-width: 0; gap: 15px; }
form > label, .pair label, .document-source { gap: 7px; font-weight: 550; }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
input, button { min-width: 0; min-height: 34px; padding: 6px 11px; border-radius: 8px; border: 1px solid var(--border-strong); color: var(--text-secondary); font: 550 12px var(--font-sans); background: white; }
input { width: 100%; height: 38px; font-size: 13px; font-weight: 400; color: var(--text-primary); }
input::placeholder { color: #78819b; }
button, .check, .login-end, .dav-bar, .remote-row, .dav-dialog header, .dav-dialog footer, .target, .file-name, .choice { display: flex; gap: 7px; align-items: center; }
button, .check { cursor: pointer; }
button { justify-content: center; white-space: nowrap; }
button:hover:enabled { color: var(--primary-strong); border-color: transparent; background: var(--surface-hover); }
button:disabled { opacity: .55; cursor: default; }
.quiet { background: transparent; border: 0; padding-inline: 8px; }
.primary { color: white; background: var(--primary-strong); border-color: transparent; }
.primary:hover:enabled { background: #423eba; color: white; }
.destructive { color: white; background: #ba2540; border-color: transparent; }
.destructive:hover:enabled { background: #a2233d; color: white; }
.red, .red:hover:enabled { color: #b82942; }
.red:hover:enabled { background: #fff0f3; }
.accent { color: var(--primary-strong); }
.login-end, .dav-dialog header { justify-content: space-between; }
.check { font-size: 12px; color: var(--text-secondary); font-weight: 450; }
.check input { width: 14px; min-height: 0; height: 14px; margin: 0; accent-color: var(--primary-strong); }
.dav-bar { gap: 9px; padding: 12px 22px; background: var(--surface-soft); }
.ok, .notice { color: #087758; }
.dav-bar span { font-size: 12px; color: var(--text-muted); margin-right: auto; text-overflow: ellipsis; white-space: nowrap; overflow: hidden; }
.remote-list { max-height: min(400px, 100dvh - 414px); min-height: 150px; overflow-y: auto; overscroll-behavior: contain; }
.remote-row { padding: 11px 22px; border-bottom: 1px solid var(--border); }
.remote-row > svg { color: var(--primary-strong); margin-right: 5px; }
.remote-name { min-width: 0; flex: 1; margin-right: 20px; }
.remote-name button { display: block; text-align: left; text-overflow: ellipsis; overflow: hidden; max-width: 100%; padding: 0; min-height: 24px; font-size: 13px; color: var(--text-primary); }
.remote-name button:hover:enabled { background: transparent; text-decoration: underline; }
time { min-width: 200px; }
.empty { min-height: 184px; display: grid; place-items: center; align-content: center; gap: 8px; color: var(--text-muted); }
.hint { padding: 14px 22px; border-top: 1px solid var(--border); }
.error, .notice { padding: 10px 14px; margin: 0 22px 16px; border-radius: 8px; }
.error { color: #ae263f; background: #fff2f4; }
.notice { background: #edfaf5; }
.dav-dialog { width: min(484px, 92vw); padding: 20px 22px; max-height: 92dvh; overflow: auto; color: var(--text-primary); border-radius: 15px; border: 1px solid var(--border); }
.dav-dialog::backdrop { background: rgb(19 24 49 / 42%); }
.dav-dialog .error { margin: 0; }
.dav-dialog header button { width: 30px; min-height: 30px; }
.dav-dialog footer { justify-content: flex-end; gap: 9px; margin-top: 3px; }
.dav-dialog h5 { font-size: 14px; }
.dav-dialog pre, .dav-dialog ul { max-height: 30dvh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.65; font-size: 12px; margin: 0; background: var(--surface-soft); border-radius: 10px; padding: 12px; }
.dav-dialog ul { padding-left: 28px; }
.target, .warning { padding: 10px 12px; border-radius: 8px; font-size: 12px; line-height: 1.6; }
.target { background: #f0f1ff; color: #4844a7; overflow-wrap: anywhere; }
.target svg { flex: none; }
.warning { background: #fff5e9; color: #954122; }
.choice { background: var(--surface-hover); gap: 4px; padding: 3px; border-radius: 10px; }
.choice button { flex: 1; min-height: 30px; border: 0; background: transparent; }
.choice button[aria-pressed=true] { background: white; color: var(--primary-strong); box-shadow: 0 1px 4px #28325221; }
.file-name { padding-right: 10px; background: var(--surface-soft); border-radius: 8px; }
.file-name small { white-space: nowrap; font-weight: 400; }
</style>
