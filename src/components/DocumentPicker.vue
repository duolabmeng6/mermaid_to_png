<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { ChevronDown, Cloud, HardDrive, LoaderCircle, Pencil, FileText, RefreshCw, Search, SearchX } from '@lucide/vue'
import { useDavListing } from '../composables/useDavDirectory'
import type { DavSync } from '../composables/useDavSync'
import { isComposingKey } from '../utils/editorInteraction'
import DavTitleSearch from './DavTitleSearch.vue'
import { isLibraryName, type DavEntry } from '../utils/davEndpoint'
import { MAX_TITLE_LENGTH, searchDocuments, type WorkDocument } from '../utils/workDocuments'
import type { LibraryFile } from '../utils/libraryFile'
import PickerRows from './PickerRows.vue'

const props = defineProps<{ documents: WorkDocument[]; active?: WorkDocument; disabled: boolean; sync: DavSync }>()
const emit = defineEmits<{
  select: [id: string]; rename: [event: Event]; remote: []; connect: []; archive: [file: LibraryFile, name: string]
}>()
const { directory, connection, online } = props.sync
const { entries, expired, restoring, retrying, retryText, canRequest } = directory
const { refreshing, error, refresh, cancelListing } = useDavListing(directory)
const id = useId()
const native = Object.hasOwn(HTMLElement.prototype, 'popover')
const root = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const panel = ref<HTMLElement>()
const search = ref<HTMLInputElement>()
const localRows = ref<InstanceType<typeof PickerRows>>()
const remoteRows = ref<InstanceType<typeof PickerRows>>()
const open = ref(false)
const query = ref('')
const cursor = ref(0)
const loading = ref('')
const key = computed(() => query.value.trim().toLowerCase())
const recent = computed(() => searchDocuments(props.documents, '', 'updatedAt'))
const locals = computed(() => !open.value ? [] : !key.value ? recent.value : recent.value.filter(doc => doc.title.toLowerCase().includes(key.value)))
const remote = computed(() => {
  if (!open.value) return []
  return !key.value ? entries.value : entries.value.filter(item => props.sync.titles.matches(item, key.value))
})
const count = computed(() => locals.value.length + remote.value.length)
const remoteIndex = computed(() => cursor.value - locals.value.length)
const focusedRows = computed(() => remoteIndex.value < 0 ? localRows.value : remoteRows.value)
const highlighted = computed(() => !count.value ? undefined :
  remoteIndex.value < 0 ? id + '-local-' + cursor.value : id + '-dav-' + remoteIndex.value)
let read: AbortController | undefined

function cancelRead() {
  read?.abort()
  loading.value = ''
}
watch(query, () => { cursor.value = 0; cancelRead(); error.value = '' }, { flush: 'sync' })
watch([locals, remote, key], ([docs, files, term], [oldDocs, oldFiles, oldTerm]) => {
  if (!open.value || term !== oldTerm) return
  if (!oldDocs.length && !oldFiles.length) return
  const selected = oldDocs[cursor.value]
  if (selected) cursor.value = Math.max(0, docs.findIndex(doc => doc.id === selected.id))
  else {
    const name = oldFiles[cursor.value - oldDocs.length]?.name
    const index = files.findIndex(item => item.name === name)
    cursor.value = index < 0 ? 0 : docs.length + index
  }
})
watch(connection, () => { cancelListing(); cancelRead(); error.value = '' })
watch(online, available => {
  if (!available) { cancelRead(); cancelListing() }
})
onBeforeUnmount(cancelRead)

function setOpen(show: boolean) {
  open.value = show
  if (!show) {
    cancelRead()
    cancelListing()
    void nextTick(props.sync.afterDialogClose)
    return
  }
  query.value = ''
  error.value = ''
  cursor.value = Math.max(0, locals.value.findIndex(doc => doc.id === props.active?.id))
  if (connection.value && online.value && !directory.isFresh()) void refresh()
  if (native && !CSS.supports('top: anchor(bottom)')) {
    const { bottom, left } = root.value!.getBoundingClientRect()
    Object.assign(panel.value!.style, { top: bottom + 8 + 'px', left: left + 'px' })
  }
  if (!native) nextTick(focusSearch)
}

function showRemote() {
  if (native) panel.value?.showPopover()
  else setOpen(true)
  if (remote.value.length) cursor.value = locals.value.length
}
defineExpose({ showRemote })

function focusSearch() {
  if (!open.value) return
  focusedRows.value?.reveal()
  search.value?.focus({ preventScroll: true })
}

function close(restoreFocus = false) {
  if (!open.value) return
  if (native) panel.value?.hidePopover()
  else setOpen(false)
  if (restoreFocus) trigger.value?.focus({ preventScroll: true })
}

function toggle(event: MouseEvent) {
  if (props.disabled) event.preventDefault()
  else if (!native) setOpen(!open.value)
}

async function chooseRemote(item: DavEntry) {
  const session = connection.value
  if (!session || loading.value === item.name || (!canRequest.value && !props.sync.byName(item.name))) return
  cancelRead()
  read = new AbortController()
  const { signal } = read
  loading.value = item.name
  error.value = ''
  try {
    if (isLibraryName(item.name)) {
      const file = await session.client.readDav(session, item, signal)
      if (file.kind === 'library' && !signal.aborted && connection.value === session) {
        close(true)
        emit('archive', file.file, item.name)
      }
    } else {
      await props.sync.openRemote(item.name, signal)
      if (!signal.aborted) close(true)
    }
  } catch (e) {
    if (!signal.aborted && !directory.handleFailure(session, e)) error.value = e instanceof Error ? e.message : '打开失败，请重试。'
  } finally {
    if (!signal.aborted) loading.value = ''
  }
}

function choose(index: number) {
  if (props.disabled || index < 0 || index >= count.value) return
  const doc = locals.value[index]
  if (!doc) return void chooseRemote(remote.value[index - locals.value.length])
  close(true)
  if (doc.id !== props.active?.id) emit('select', doc.id)
}

function navigate(event: KeyboardEvent) {
  if (event.target instanceof HTMLButtonElement && event.key !== 'Escape') return
  if (isComposingKey(event) || event.ctrlKey || event.metaKey || event.altKey) return
  switch (event.key) {
    case 'Escape': close(true); break
    case 'Tab':
      if (!event.shiftKey) return
      close(true)
      break
    case 'Enter':
      if (focusedRows.value?.alignCursor()) choose(cursor.value)
      break
    case 'PageDown': case 'PageUp': {
      const step = focusedRows.value?.pageSize() ?? 1
      cursor.value = Math.max(0, Math.min(count.value - 1, cursor.value + (event.key === 'PageDown' ? step : -step)))
      break
    }
    case 'ArrowDown': case 'ArrowUp':
      if (count.value) cursor.value = (cursor.value + (event.key === 'ArrowDown' ? 1 : -1) + count.value) % count.value
      break
    default: return
  }
  event.preventDefault()
  event.stopPropagation()
}

// Light dismissal for browsers without the Popover API.
if (!native) watch(open, (visible, _, cleanup) => {
  if (!visible) return
  const outside = (event: PointerEvent) => { if (!root.value?.contains(event.target as Node)) close() }
  document.addEventListener('pointerdown', outside, true)
  cleanup(() => document.removeEventListener('pointerdown', outside, true))
})

function cancelRename(event: KeyboardEvent) {
  if (isComposingKey(event)) return
  const input = event.target as HTMLInputElement
  input.value = props.active?.title ?? ''
  input.blur()
}
</script>

<template>
  <div ref="root" class="document-picker" :class="{ expanded: open }"
    @focusout="event => { if (event.relatedTarget && !root?.contains(event.relatedTarget as Node)) close() }">
    <label class="document-title">
      <Cloud v-if="active?.sync" :size="16" aria-hidden="true" /><FileText v-else :size="16" aria-hidden="true" />
      <input aria-label="文档名称" :value="active?.title" :title="active?.title + ' · 点击重命名'" :maxlength="MAX_TITLE_LENGTH"
        :disabled="disabled" @change="emit('rename', $event)" @keydown.esc="cancelRename"
        @keydown.enter="!isComposingKey($event) && ($event.target as HTMLInputElement).blur()" />
      <Pencil :size="13" aria-hidden="true" />
    </label>
    <button ref="trigger" class="document-switch" type="button" aria-label="选择文档" title="切换文档"
      :aria-disabled="disabled" :aria-expanded="open" aria-haspopup="dialog" :aria-controls="id"
      :popovertarget="native ? id : undefined" @click="toggle" @keydown.down.prevent="trigger?.click()">
      <ChevronDown :size="16" aria-hidden="true" />
    </button>
    <section ref="panel" :id="id" class="switch-panel" role="dialog" aria-label="切换文档"
      :hidden="!native && !open" :popover="native ? 'auto' : undefined"
      @beforetoggle="setOpen($event.newState === 'open')" @toggle="focusSearch" @keydown="navigate">
      <template v-if="open">
        <label class="switch-search">
          <Search :size="17" aria-hidden="true" />
          <input ref="search" v-model="query" type="search" role="combobox" aria-label="搜索文档名称"
            autocomplete="off" :placeholder="connection ? '搜索本地文档和远端文件' : '搜索文档名称'" aria-autocomplete="list" aria-expanded="true"
            :aria-controls="id + '-list'" :aria-activedescendant="highlighted" />
        </label>
        <div :id="id + '-list'" role="listbox" aria-label="文档列表" class="choices"
          :class="{ split: locals.length && remote.length }" @mousedown.prevent>
          <div class="switch-caption">
            <span><HardDrive :size="15" />本地文档 <b>{{ locals.length }}</b></span>
          </div>
          <PickerRows v-if="locals.length" ref="localRows" label="本地文档" :items="locals" :sync="sync" :cursor="cursor"
            :prefix="id + '-local-'" @highlight="cursor = $event" @choose="choose" />
          <div v-else-if="!documents.length" class="no-match">
            <FileText :size="17" />{{ active?.code ? '首页示例修改后自动保存' : '开始绘图后自动保存' }}
          </div>
          <div v-else class="no-match"><SearchX :size="17" />{{ connection ? '没有匹配的本地文档' : '没有找到匹配的文档' }}</div>
          <div class="switch-caption dav">
            <span :title="connection?.base"><Cloud :size="16" />远端 WebDAV <b v-if="connection">{{ remote.length }}</b></span>
            <template v-if="retrying">
              <span class="wait">{{ retryText }}</span>
              <button type="button" @click="close(true); emit('connect')">重连设置</button>
            </template>
            <template v-else-if="connection">
              <button type="button" class="remote-link" title="管理远端文件" @click="close(true); emit('remote')">管理</button>
              <button v-if="loading" type="button" @click="cancelRead(); focusSearch()">取消读取</button>
              <button v-else type="button" title="刷新远端列表" aria-label="刷新远端列表" :aria-disabled="!canRequest || refreshing"
                @click="canRequest && !refreshing && refresh()">
                <RefreshCw :size="14" :class="{ spinning: refreshing }" />
              </button>
            </template>
            <template v-else-if="restoring">
              <span class="wait"><LoaderCircle :size="14" class="spinning" />连接中</span>
              <button type="button" @click="directory.disconnect()">取消连接</button>
            </template>
            <button v-else type="button" class="connect" @click="close(true); emit('connect')">
              {{ expired || directory.profile.value?.credential ? '重新连接' : '连接 WebDAV' }}
            </button>
          </div>
          <div v-if="error && !retrying" class="warning" role="alert">{{ error }}</div>
          <div v-else-if="connection && !online" class="warning" role="status">已离线，可打开已关联的本地文档。</div>
          <div v-else-if="!connection && !restoring && !retrying && (expired || directory.warning.value)" class="warning" role="status">
            {{ expired ? '登录已失效，请重新连接。' : directory.warning.value }}
          </div>
          <DavTitleSearch v-if="connection && key && !error && !refreshing" :sync="sync" />
          <PickerRows v-if="remote.length" ref="remoteRows" label="远端 WebDAV" :items="remote" :sync="sync" :pending="loading"
            :cursor="remoteIndex" :prefix="id + '-dav-'" @highlight="cursor = locals.length + $event"
            @choose="choose(locals.length + $event)" />
          <div v-else-if="connection && !error" class="no-match" role="status">
            {{ refreshing ? '正在读取目录…' : key ? (sync.titles.unknown.value.length ? '已知名称中暂无匹配' : '没有匹配的远端文件') : '这里还没有工坊文档' }}
          </div>
        </div>
        <div class="key-hints" aria-hidden="true" @mousedown.prevent>
          <span><kbd>↑</kbd><kbd>↓</kbd>选择</span>
          <span v-if="count > 6"><kbd>PgUp</kbd><kbd>PgDn</kbd>翻页</span>
          <span><kbd>Enter</kbd>打开</span><span><kbd>Esc</kbd>关闭</span>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
.document-picker, .document-title, .document-switch, .switch-search, .switch-caption,
.switch-caption span, .switch-caption button, .no-match, .key-hints, .key-hints span { display: flex; align-items: center; }
.document-picker {
  position: relative;
  anchor-name: --document-picker;
  border-radius: 9px;
  background: var(--surface-soft);
  color: var(--text-muted);
  border: var(--line);
}
.document-picker:is(:focus-within, .expanded) {
  border-color: #9b9ef6;
  box-shadow: 0 0 0 3px #5865ff12;
  background: white;
}
.document-title { gap: 8px; padding-inline: 10px; cursor: text; }
.document-title svg:first-child { color: var(--primary-strong); }
input { min-width: 0; padding: 0; background: transparent; border: 0; color: var(--text-primary); font: 13px var(--font-sans); }
input:focus { outline: none; }
@media (width < 1410px) {
  .document-picker .document-title input { width: clamp(104px, 100vw - 1176px, 153px); }
}
.document-title input { font-size: 14px; font-weight: 600; width: clamp(135px, 12vw, 280px); text-overflow: ellipsis; }
.document-switch {
  justify-content: center; width: 36px; height: 32px; border: 0;
  border-left: var(--line); border-radius: 0 8px 8px 0;
  background: transparent; color: inherit; cursor: pointer;
}
.document-switch:is(:hover, :focus-visible, [aria-expanded=true]) { background: #eeefff; color: var(--primary-strong); }
.document-switch[aria-disabled=true] { cursor: wait; opacity: .6; }
.document-switch[aria-expanded=true] svg { rotate: 180deg; }
.switch-panel {
  position: absolute; inset: calc(100% + 9px) auto auto -1px;
  width: max(100%, 388px); margin: 0; padding: 10px 8px 0;
  border: var(--line-strong); border-radius: 14px;
  box-shadow: 0 14px 38px #1a25451c, 0 2px 7px #1a25450d;
  background: var(--surface); color: var(--text-secondary); overflow: hidden;
}
.switch-panel[popover] {
  position: fixed; inset: auto;
  position-anchor: --document-picker;
  top: calc(anchor(bottom) + 8px); left: anchor(left);
  width: 388px;
  width: max(anchor-size(width), 388px);
}
.switch-search {
  gap: 9px; margin-inline: 2px; padding: 0 10px; height: 36px;
  color: var(--text-muted); background: var(--surface-soft);
  border: var(--line); border-radius: 8px;
}
.switch-search:focus-within { color: var(--primary-strong); border-color: #b3b6fa; background: white; }
.switch-search input { flex: 1; }
.switch-caption, .key-hints { font-size: 11.5px; color: var(--text-muted); }
.switch-caption { gap: 2px; padding: 4px 6px 4px 10px; min-height: 38px; font-weight: 600; }
.switch-caption span { gap: 7px; margin-right: auto; }
.switch-caption svg { flex: none; }
.switch-caption b {
  padding: 1px 6px; color: var(--text-muted); font-size: 11px; font-weight: 550;
  border-radius: 5px; background: var(--surface-hover); font-variant-numeric: tabular-nums;
}
.switch-caption.dav { margin-top: 6px; padding-top: 7px; border-top: var(--line); }
.switch-caption .wait { gap: 5px; margin: 0 4px 0 0; font-weight: 450; }
.switch-caption button {
  padding: 4px 7px; border: none; border-radius: 6px; min-height: 26px;
  font: 550 12px var(--font-sans); color: var(--primary-strong); background: none; cursor: pointer;
}
.switch-caption button:hover { background: var(--surface-hover); }
.switch-caption .connect { background: #f1f1ff; padding-inline: 10px; }
.switch-caption [aria-disabled=true] { opacity: .6; cursor: default; }
.choices .rows { max-height: min(324px, 100dvh - 310px); }
.choices.split .rows { max-height: min(216px, (100dvh - 310px) / 2); }
.no-match { justify-content: center; gap: 8px; padding: 17px 0; font-size: 12px; color: var(--text-muted); }
.warning { border-radius: 7px; background: #fff5e6; color: #924b03; padding: 7px 10px; margin: 3px; font-size: 12px; line-height: 1.55; }
.key-hints { gap: 12px; flex-wrap: wrap; margin: 8px -8px 0; padding: 9px 15px; background: var(--surface-soft); border-top: var(--line); }
.key-hints span { gap: 4px; }
kbd { border: var(--line-strong); border-radius: 4px; padding: 1px 4px; background: white; font: 11px var(--font-sans); }
@media (prefers-reduced-motion: no-preference) {
  .spinning { animation: spin 1.2s linear infinite; }
}
@keyframes spin { to { transform: rotate(360deg); } }
</style>
