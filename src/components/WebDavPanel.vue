<script setup lang="ts">
import { modifiedAt } from '../utils/documentTime'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import {
  Cloud, CloudUpload, Download, Eye, FileText, Files, FolderOpen, LoaderCircle, RefreshCw, Search, Trash2, Upload, X,
} from '@lucide/vue'
import { changeDav, createDav, DavDeleteConfirmation, displayName, isLibraryName, readDav, remoteName,
  type DavEntry, type DavFile } from '../utils/webDav'
import { useListWindow } from '../composables/useListWindow'
import { useDavListing } from '../composables/useDavDirectory'
import type { DavSync } from '../composables/useDavSync'
import DavDocumentFiles from './DavDocumentFiles.vue'
import { companion, MARKDOWN_EXTENSION } from '../utils/davMarkdown'
import { LIBRARY_EXTENSION, libraryFileName, serializeLibraryFile, type LibraryFile } from '../utils/libraryFile'
import { serializeWorkDocument, type DocumentLibrary, type WorkDocument } from '../utils/workDocuments'
import DavTitleSearch from './DavTitleSearch.vue'
import FileActions from './FileActions.vue'
import StudioSelect from './StudioSelect.vue'
import { saveBlob } from '../utils/exportDiagram'

const props = defineProps<{
  library: DocumentLibrary
  sample?: WorkDocument
  status: string
  disabled: boolean
  sync: DavSync
  canLink: boolean
  importDocument: (document: WorkDocument) => boolean | undefined | Promise<boolean | undefined>
}>()
const emit = defineEmits<{ archive: [file: LibraryFile, name: string]; opened: []; settings: []; bind: [] }>()
const { directory, connection, byName, link, busy, online } = props.sync
const { entries, expired, retrying, retryText, restoring, canRequest } = directory
const query = ref('')
const filtered = computed(() => {
  const term = query.value.trim().toLowerCase()
  return term ? entries.value.filter(e => props.sync.titles.matches(e, term)) : entries.value
})
const { list, rows, padding, reset } = useListWindow(() => filtered.value, 70)
watch(query, reset)
const { refreshing, error, refresh, cancelListing } = useDavListing(directory)
const loadingName = ref('')
const pending = ref(false)
const notice = ref('')
const dialog = ref<HTMLDialogElement>()
const selected = shallowRef<DavFile>()
const deletion = shallowRef<DavDeleteConfirmation>()
const typedName = ref('')
const labels = { upload: '上传备份', view: '查看远端文件', update: '更新远端文件', remove: '删除远端文件' }
const action = ref<keyof typeof labels>('upload')
const uploading = computed(() => action.value === 'upload' || action.value === 'update')
const isLibrary = ref(false)
const withTrash = ref(false)
const localId = ref('')
const documentOptions = computed(() => props.library.documents.map((doc, i) => ({
  value: doc.id, label: (i + 1) + '. ' + doc.title + (doc.id === props.library.activeId ? '（当前）' : ''), icon: FileText,
})))
const localDoc = computed(() => props.sample ?? props.library.documents.find(item => item.id === localId.value))
const name = ref('')
const extension = computed(() => isLibrary.value ? LIBRARY_EXTENSION : MARKDOWN_EXTENSION)
const blocked = computed(() => pending.value || props.disabled)
let current: AbortController | undefined

function describeSize(size: number | null) {
  return size === null ? '' : size < 1024 ? size + ' B' : (size / 1024).toFixed(1) + ' KB'
}
function suggestName() {
  if (isLibrary.value) { name.value = libraryFileName(); return }
  const title = (localDoc.value?.title ?? '').replace(/[\\/:*?"<>|%\u0000-\u001f]/g, '-')
  name.value = localDoc.value?.sync ? title.slice(0, 77) + ' 备份' : title
}
async function run<T>(task: (signal: AbortSignal) => Promise<T>, file = '') {
  if (blocked.value) return
  const session = connection.value
  pending.value = true
  loadingName.value = file
  error.value = notice.value = ''
  current = new AbortController()
  const { signal } = current
  try { return await task(signal) }
  catch (e) {
    if (!signal.aborted && !directory.handleFailure(session, e)) error.value = e instanceof Error ? e.message : '操作失败，请重试。'
  } finally {
    current = undefined
    loadingName.value = ''
    pending.value = false
  }
}
function openRemote(item: DavEntry) {
  void run(async signal => {
    await props.sync.openRemote(item.name, signal)
    if (!signal.aborted) emit('opened')
  }, item.name)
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
    if (file.kind === 'document') props.sync.titles.remember(item, file.document.title)
    if (next !== 'view' && !file.entry.etag) {
      throw new Error('服务器未提供强 ETag，无法核对文件版本。可查看、下载或另存为新文件。')
    }
    return file
  }, item.name)
  if (preview) await show(next, preview)
}
function submit() {
  const remote = connection.value
  if (!remote || !canRequest.value || action.value === 'view' || (selected.value && byName(selected.value.entry.name))) return
  void run(async signal => {
    const remove = action.value === 'remove'
    if (!remove && (isLibrary.value ? !props.library.documents.length : !localDoc.value)) return
    const source = remove ? null : isLibrary.value
      ? serializeLibraryFile(props.library, withTrash.value) : serializeWorkDocument(localDoc.value!)
    if (action.value === 'upload') await createDav(remote, remoteName(name.value, isLibrary.value), source!, signal)
    else if (remove && deletion.value) {
      const challenge = deletion.value
      deletion.value = undefined
      await challenge.confirm(remote, selected.value!, typedName.value + extension.value, signal)
    } else {
      try { await changeDav(remote, selected.value!, source, signal) }
      catch (e) {
        if (!(e instanceof DavDeleteConfirmation)) throw e
        deletion.value = e
        typedName.value = ''
        await nextTick()
        dialog.value?.querySelector<HTMLInputElement>('.confirm-name')?.focus()
        return
      }
    }
    if (signal.aborted) return
    notice.value = remove ? '已删除远端文件，本地文档不变。' : action.value === 'upload' ? '已上传到 WebDAV。' : '远端文件已更新。'
    dialog.value?.close()
    query.value = ''
    directory.invalidate()
    void refresh(true)
  })
}
function download(file: DavFile, config = false) {
  if (config && file.kind === 'document') {
    saveBlob(new Blob([file.config], { type: 'application/json' }), companion(file.entry.name))
    return
  }
  const type = file.kind === 'document' ? 'text/markdown;charset=utf-8' : 'application/json'
  saveBlob(new Blob([file.source], { type }), file.entry.name)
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
  deletion.value = undefined
  if (!notice.value) error.value = ''
}
function cancel() {
  current?.abort()
  cancelListing()
}
watch(connection, () => {
  cancel()
  dialog.value?.close()
  query.value = notice.value = error.value = ''
})
onMounted(() => {
  if (connection.value && online.value && !directory.isFresh()) void refresh()
})
onBeforeUnmount(() => {
  cancel()
  directory.invalidate()
})
</script>

<template>
  <section class="dav-panel" aria-label="WebDAV 文件" :aria-busy="pending || refreshing">
    <div v-if="retrying && !connection" class="connect">
      <span class="symbol"><Cloud :size="30" /></span>
      <h4>WebDAV 暂时不可用</h4>
      <p>本地文档可继续编辑。{{ retryText }}</p>
      <button type="button" class="primary" :disabled="!canRequest" @click="directory.retryNow">
        <RefreshCw :size="15" :class="{ spinning: restoring }" />立即重连
      </button>
      <button type="button" class="quiet" @click="emit('settings')">重连设置</button>
    </div>
    <div v-else-if="restoring && !connection" class="connect" role="status">
      <LoaderCircle :size="22" class="spinning" />正在连接 WebDAV…
      <button type="button" @click="directory.disconnect()">取消连接</button>
    </div>
    <div v-else-if="!connection" class="connect">
      <span class="symbol"><Cloud :size="30" /></span>
      <h4>{{ expired ? '登录已失效，请重新连接' : '在另一台电脑上继续编辑' }}</h4>
      <p>首次使用，先将本地文档关联到 WebDAV。<br />已有远端文件，连接后选择「打开编辑」。</p>
      <button type="button" class="primary" @click="emit('settings')"><Cloud :size="16" />连接 WebDAV</button>
    </div>
    <template v-else>
      <div class="dav-bar">
        <label class="search">
          <Search :size="16" aria-hidden="true" />
          <input v-model="query" type="search" aria-label="搜索远端文件" placeholder="搜索文档标题或文件名" />
        </label>
        <button v-if="retrying" type="button" class="quiet" :disabled="blocked || !canRequest" @click="directory.retryNow">
          <RefreshCw :size="14" :class="{ spinning: restoring }" />立即重连
        </button>
        <button v-else type="button" class="quiet" aria-label="刷新" :disabled="blocked || refreshing || !canRequest" @click="notice = ''; refresh()">
          <RefreshCw :size="14" :class="{ spinning: refreshing }" />{{ refreshing ? '刷新中' : '刷新' }}
        </button>
        <button type="button" :disabled="blocked || !canRequest" @click="show('upload')"><Upload :size="15" />上传备份</button>
        <button v-if="!link && canLink" type="button" class="primary" :disabled="blocked || busy || !canRequest" @click="emit('bind')">
          <CloudUpload :size="15" />关联当前文档
        </button>
      </div>
      <DavTitleSearch v-if="query.trim() && !refreshing && !error" :sync="sync" />
      <div ref="list" class="remote-list" :style="padding">
        <div v-if="!filtered.length" class="empty">
          <FolderOpen :size="28" />
          <strong>{{ refreshing ? '正在读取目录…' : query.trim() ? (sync.titles.unknown.value.length ? '已知名称中暂无匹配' : '没有匹配的远端文件') : '这里还没有工坊文档' }}</strong>
          <button v-if="query.trim()" class="quiet accent" type="button" @click="query = ''">清除搜索</button>
          <small v-else>只显示此目录内的工坊文档和文档库 JSON 文件。</small>
        </div>
        <template v-else>
          <div class="heading" aria-hidden="true">
            <span class="remote-name">文档标题 / 文件名</span><span class="location">本机关联</span>
            <span class="modified">远端修改时间</span><span class="actions">操作</span>
          </div>
          <div class="file-list">
            <div v-for="item in rows" :key="item.name" class="remote-row">
              <div class="remote-name">
                <span class="kind"><component :is="isLibraryName(item.name) ? Files : FileText" :size="17" /></span>
                <div>
                  <button type="button" class="quiet" :title="item.name" :disabled="blocked || !canRequest"
                    @click="inspect(item, 'view')">{{ sync.titles.title(item) }}</button>
                  <small v-if="sync.titles.alias(item)" class="alias" :title="item.name">远端文件名 {{ item.name }}</small>
                  <small v-else>{{ isLibraryName(item.name) ? '文档库备份' : 'Markdown · 含出图设置' }}{{ item.size === null ? '' : ' · ' + describeSize(item.size) }}</small>
                </div>
              </div>
              <div class="location">
                <span v-if="byName(item.name)" class="tag linked" :title="byName(item.name)?.title">已关联本机</span>
                <span v-else class="tag">{{ isLibraryName(item.name) ? '备份' : '仅远端' }}</span>
              </div>
              <time class="modified">{{ item.modified === null ? '—' : modifiedAt(item.modified) }}</time>
              <div class="actions">
                <button v-if="loadingName === item.name" type="button" class="quiet" @click="current?.abort()">
                  <LoaderCircle class="spinning" :size="14" />取消读取
                </button>
                <template v-else>
                  <button v-if="!isLibraryName(item.name) && canLink" type="button" class="quiet accent"
                    :disabled="blocked || (!canRequest && !byName(item.name))" @click="openRemote(item)">
                    {{ byName(item.name) ? '继续编辑' : '打开编辑' }}
                  </button>
                  <button v-else type="button" class="quiet accent" :disabled="blocked || !canRequest" @click="inspect(item, 'view')">查看</button>
                  <FileActions v-if="!byName(item.name)" :name="item.name" :disabled="blocked || !canRequest">
                    <button v-if="!isLibraryName(item.name) && canLink" type="button" @click="inspect(item, 'view')"><Eye :size="14" />查看</button>
                    <button type="button" :disabled="!!sample && isLibraryName(item.name)" @click="inspect(item, 'update')"><CloudUpload :size="14" />更新远端文件</button>
                    <hr />
                    <button type="button" class="danger" @click="inspect(item, 'remove')"><Trash2 :size="14" />删除远端文件</button>
                  </FileActions>
                  <button v-else type="button" class="quiet inspect" aria-label="查看" title="查看远端文件"
                    :disabled="blocked || !canRequest" @click="inspect(item, 'view')"><Eye :size="16" /></button>
                </template>
              </div>
            </div>
          </div>
        </template>
      </div>
      <div class="hint">
        <span>{{ filtered.length }} 份远端文件</span>
        <span>{{ retrying ? '列表显示上次读取的文件，' + retryText : !online ? '已离线，列表显示上次读取的文件。' : canLink ? '首次打开编辑后自动同步。上传备份只传一次。' :
          '本地存储不可用，暂时只能手动传输文件。' }}</span>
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
          <span>{{ connection?.base }}{{ selected?.kind === 'library' ? selected.entry.name : '' }}</span>
        </div>
        <template v-if="uploading">
          <p v-if="action === 'upload'">只上传这一次。后续编辑不会修改此备份，也不会改变现有同步关联。</p>
          <div v-if="action === 'upload'" class="choice" role="group" aria-label="上传范围">
            <button v-for="all in [false, true]" :key="String(all)" type="button" :aria-pressed="isLibrary === all"
              :disabled="blocked || (all && !!sample)" @click="isLibrary = all; suggestName()">{{ all ? '全部文档' : '单份文档' }}</button>
          </div>
          <template v-if="isLibrary">
            <p>包含全部 {{ library.documents.length }} 份文档及出图设置，不含 AI 或 WebDAV 配置。</p>
            <label v-if="library.trash?.length" class="check">
              <input v-model="withTrash" type="checkbox" :disabled="blocked" />同时上传回收站中的 {{ library.trash.length }} 份文档
            </label>
          </template>
          <p v-else-if="library.emptyCanvas">当前是空白画布。开始绘图并保存后可备份全部文档。</p>
          <p v-else-if="sample">当前为首页示例，可单独上传。保存到本地后可备份全部文档。</p>
          <div v-else class="document-source"><span>选择本地文档</span>
            <StudioSelect v-model="localId" label="选择本地文档" :disabled="blocked" :options="documentOptions"
              @update:model-value="suggestName" />
          </div>
          <label v-if="action === 'upload'">远端文件名
            <span class="file-name">
              <input v-model="name" aria-label="远端文件名" :disabled="blocked" required maxlength="80" /><small>{{ extension }}</small>
            </span>
          </label>
          <DavDocumentFiles v-if="!isLibrary" :stem="selected ? displayName(selected.entry) : name" />
          <p v-if="action === 'update'" class="warning">确认用上方本地内容覆盖远端文件？
            <template v-if="selected?.kind === 'library'">远端原有的 {{ selected.file.library.documents.length }} 份文档及回收站内容将被替换。</template>
            <template v-else>将更新「{{ selected?.document.title }}」的 Markdown 和同名配置文件。</template>
          </p>
        </template>
        <template v-else-if="selected">
          <h5 v-if="selected.kind === 'library'">文档库 · {{ selected.file.library.documents.length }} 份文档 · 回收站 {{ selected.file.library.trash?.length ?? 0 }} 份</h5>
          <h5 v-else>{{ selected.document.title }}</h5>
          <DavDocumentFiles v-if="selected.kind === 'document'" :stem="displayName(selected.entry)"
            :downloadable="action === 'view' || !!deletion" :disabled="blocked" @download="download(selected!, $event)" />
          <pre v-if="selected.kind === 'document'" tabindex="0">{{ selected.document.code.slice(0, 3000) || '空白文档' }}{{ selected.document.code.length > 3000 ? '…' : '' }}</pre>
          <ul v-else><li v-for="doc in selected.file.library.documents" :key="doc.id">{{ doc.title }}</li></ul>
          <p v-if="action === 'view' && selected.kind === 'document'">导入的本地副本独立保存，不会同步到远端。</p>
          <template v-if="deletion">
            <p class="warning" role="alert">{{ deletion.message }}删除前会再次核对内容，但无法阻止其他设备在最后一刻写入。请先确认无人编辑。</p>
            <label>输入「{{ displayName(selected.entry) }}」确认删除
              <input v-model="typedName" class="confirm-name" aria-label="确认远端文件名" autocomplete="off" spellcheck="false" :readonly="blocked" />
            </label>
          </template>
          <p v-else-if="action === 'remove'" class="warning">{{ selected.kind === 'document' ? '确认删除远端 Markdown 和同名配置文件？' : '确认删除此远端文档库？' }}不会进入本地回收站，本地文档不受影响。</p>
        </template>
        <p v-if="error && dialog?.open" class="error" role="alert">{{ error }}</p>
        <footer>
          <button type="button" autofocus :disabled="blocked" @click="close">{{ action === 'view' ? '返回' : '取消' }}</button>
          <template v-if="action === 'view' && selected">
            <button v-if="selected.kind === 'library'" type="button" :disabled="blocked" @click="download(selected)"><Download :size="14" />下载文件</button>
            <button type="button" class="primary" :disabled="blocked" @click="importFile(selected)">
              {{ selected.kind === 'library' ? '导入全部文档' : '导入本地副本' }}
            </button>
          </template>
          <template v-else-if="deletion && selected">
            <button v-if="selected.kind === 'library'" type="button" :disabled="blocked" @click="download(selected)"><Download :size="14" />先下载副本</button>
            <button type="submit" class="destructive" :disabled="blocked || !canRequest || typedName + extension !== deletion.name">直接删除远端文件</button>
          </template>
          <button v-else type="submit" :class="action === 'remove' ? 'destructive' : 'primary'" :disabled="blocked || !canRequest">
            {{ pending ? '正在处理…' : action === 'remove' ? '确认删除' : action === 'update' ? '确认更新' : '上传' }}
          </button>
        </footer>
      </form>
    </dialog>
  </section>
</template>

<style scoped>
.dav-panel { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.connect { margin: auto; display: grid; justify-items: center; gap: 12px; text-align: center; padding-bottom: 44px; }
.connect p { font-size: 13px; line-height: 1.8; }
.connect button { margin-top: 10px; min-width: 142px; min-height: 38px; font-size: 13px; }
.symbol { display: grid; place-items: center; width: 61px; height: 61px; border-radius: 18px; color: var(--primary-strong); background: #eeefff; margin-bottom: 4px; }
h4, h5 { margin: 0; font-size: 16px; overflow-wrap: anywhere; }
p, small, time, .hint { color: var(--text-muted); font-size: 12px; line-height: 1.65; overflow-wrap: anywhere; margin: 0; }
form, form > label, .document-source { display: grid; min-width: 0; gap: 15px; }
form > label, .document-source { gap: 7px; font-weight: 550; }
input, button { min-width: 0; min-height: 34px; padding: 6px 11px; border-radius: 8px; border: var(--line-strong); color: var(--text-secondary); font: 550 12px var(--font-sans); background: white; }
input { width: 100%; height: 38px; font-size: 13px; font-weight: 400; color: var(--text-primary); }
input::placeholder { color: #78819b; }
button, .check, .dav-bar, .heading, .remote-row, .dav-dialog header, .dav-dialog footer, .target, .file-name, .choice { display: flex; gap: 7px; align-items: center; }
button, .check { cursor: pointer; }
button { justify-content: center; white-space: nowrap; }
button:hover:enabled { color: var(--primary-strong); border-color: transparent; background: var(--surface-hover); }
button:disabled { opacity: .55; cursor: default; }
.quiet { background: transparent; border: 0; padding-inline: 8px; }
.primary { color: white; background: var(--primary-strong); border-color: transparent; }
.primary:hover:enabled { background: #423eba; color: white; }
.destructive { color: white; background: #ba2540; border-color: transparent; }
.destructive:hover:enabled { background: #a2233d; color: white; }
.accent { color: var(--primary-strong); }
.dav-dialog header { justify-content: space-between; }
.check { font-size: 12px; color: var(--text-secondary); font-weight: 450; }
.check input { width: 14px; min-height: 0; height: 14px; margin: 0; accent-color: var(--primary-strong); }
.dav-bar { gap: 9px; padding: 8px 22px 16px; }
.search { position: relative; margin-right: auto; }
.search svg { position: absolute; inset: 10px auto auto 11px; color: var(--text-muted); }
.search input { width: 275px; height: 36px; padding-left: 34px; }
.notice { color: #087758; }
.remote-list { overflow-anchor: none; flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; border-block: var(--line); }
.heading, .remote-row { padding-inline: 22px; gap: 0; }
.file-list { height: var(--list-height); padding-top: var(--before); }
.remote-row { height: var(--row-height); }
.remote-row + .remote-row { border-top: var(--line); }
.remote-row:hover { background: #fafaff; }
.heading { padding-block: 0; height: 36px; color: var(--text-muted); font-size: 12px; font-weight: 600; background: var(--surface-soft); position: sticky; top: 0; z-index: 1; }
.remote-name { display: flex; align-items: center; min-width: 0; flex: 1; gap: 12px; margin-right: 12px; }
.remote-name > div { min-width: 0; }
.remote-name .alias { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kind { display: flex; color: #167a9b; padding: 9px; background: #e6f6fb; border-radius: 10px; }
.remote-name button { display: block; text-align: left; text-overflow: ellipsis; overflow: hidden; max-width: 100%; padding: 0; min-height: 24px; font-size: 13px; color: var(--text-primary); }
.remote-name button:hover:enabled { background: transparent; text-decoration: underline; }
small { margin-top: 4px; display: block; font-size: 11.5px; }
.location { width: 142px; }
.tag { display: inline-flex; padding: 3px 8px; border-radius: 6px; font-size: 11.5px; font-weight: 500; color: #146c87; background: #e8f6fa; }
.linked { color: #087556; background: #e9f8f1; }
.modified { width: 170px; }
.actions { width: 116px; display: flex; align-items: center; justify-content: flex-end; gap: 3px; }
.inspect { width: 32px; }
.empty { height: 100%; display: grid; place-items: center; align-content: center; gap: 8px; color: var(--text-muted); }
.hint { display: flex; gap: 12px; justify-content: space-between; padding: 20px 22px; }
.error, .notice { padding: 10px 14px; margin: 0 22px 16px; border-radius: 8px; }
.error { color: #ae263f; background: #fff2f4; }
.notice { background: #edfaf5; }
.dav-dialog { width: min(484px, 92vw); padding: 20px 22px; max-height: 92dvh; overflow: auto; color: var(--text-primary); border-radius: 15px; border: var(--line); }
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
