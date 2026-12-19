<script setup lang="ts">
import { computed, nextTick, watch } from 'vue'
import {
  ChevronDown, CircleAlert, Cloud, CloudCheck, CloudOff, CloudUpload, FolderOpen, Link2Off,
  LoaderCircle, RefreshCw, ShieldCheck, Split,
} from '@lucide/vue'
import { useFloatingPanel } from '../composables/useFloatingPanel'
import type { DavSync } from '../composables/useDavSync'
import { DOCUMENT_EXTENSION } from '../utils/libraryFile'

const props = defineProps<{ sync: DavSync; status: string; disabled: boolean }>()
const emit = defineEmits<{ manage: []; show: [action: 'bind' | 'compare' | 'unlink'] }>()
const { link, active, connected, connection, busy, transferring, error, conflict, online, save, setAutomatic } = props.sync
const { id, trigger, panel, open, close, native } = useFloatingPanel()
const platform = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ S' : 'Ctrl S'
const time = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
const unavailable = computed(() => !online.value || !connected.value)
const state = computed(() => {
  if (props.status !== '已保存') return { icon: LoaderCircle, title: props.status, kind: 'working' }
  const target = link.value
  if (!target) return { icon: ShieldCheck, title: '已保存到本地', kind: 'local' }
  if (transferring.value) return { icon: LoaderCircle, title: '同步中…', kind: 'working' }
  if (!online.value) return { icon: CloudOff, title: target.dirty ? '离线 · 待同步' : '离线 · 已保存', kind: 'paused' }
  if (!connected.value) return { icon: CloudOff, title: target.dirty ? '待连接同步' : 'WebDAV 未连接', kind: 'paused' }
  if (conflict.value) return { icon: Split, title: '版本冲突', kind: 'warning' }
  if (error.value) return { icon: CircleAlert, title: '同步失败', kind: 'warning' }
  if (target.dirty) return { icon: CloudUpload, title: '待同步', kind: 'pending' }
  return { icon: CloudCheck, title: '已同步', kind: 'synced' }
})
watch(() => active.value?.id, () => close())
async function focusPanel() {
  trigger.value?.focus()
  open.value = true
  await nextTick()
  panel.value?.querySelector<HTMLButtonElement>('button:enabled')?.focus()
}
function manage() { close(); emit('manage') }
function show(action: 'bind' | 'compare' | 'unlink') { close(true); emit('show', action) }
</script>

<template>
  <div class="sync-control" @keydown.esc.stop.prevent="close(true)">
    <button ref="trigger" type="button" class="save-status" :class="state.kind"
      :aria-expanded="open" :aria-controls="open ? id : undefined" aria-haspopup="dialog"
      title="保存与同步" @click="open = !open" @keydown.down.prevent="focusPanel">
      <component :is="state.icon" :size="16" aria-hidden="true" />
      <span role="status">{{ state.title }}</span><ChevronDown :size="13" aria-hidden="true" />
    </button>
    <div v-if="open" :id="id" ref="panel" class="sync-panel" :popover="native ? 'auto' : undefined"
      role="dialog" aria-label="保存与同步">
      <header>
        <div class="symbol"><Cloud v-if="link" :size="20" /><ShieldCheck v-else :size="20" /></div>
        <div>
          <strong :title="link?.name">{{ link ? link.name.slice(0, -DOCUMENT_EXTENSION.length) : '本地自动保存' }}</strong>
          <small>{{ link ? 'WebDAV · 上次同步 ' + time.format(new Date(link.syncedAt)) : '修改会自动保存在当前浏览器中' }}</small>
        </div>
      </header>
      <template v-if="link">
        <p v-if="!online" class="note">本机改动已保留。联网后可继续同步。</p>
        <p v-else-if="!connected" class="note">{{ connection ? '当前连接与文档不匹配，请切换回原来的目录和账号。' : '请重新连接原来的 WebDAV 目录和账号。应用密码仅在本页使用。' }}</p>
        <p v-else-if="conflict" class="warning">两端都有新改动，已暂停同步。请选择要保留的版本。</p>
        <p v-else-if="error" class="warning">{{ error }} 本机文档已保留。</p>
        <button v-if="online && !connected" class="primary" type="button" @click="manage"><Cloud :size="15" />连接 WebDAV</button>
        <button v-else-if="conflict" class="primary" type="button" :disabled="busy || disabled || !online" @click="show('compare')">
          <Split :size="15" />比较两个版本
        </button>
        <button v-else class="primary" type="button" :disabled="busy || disabled || unavailable" @click="close(true); save()">
          <RefreshCw :size="14" />{{ error ? '重试同步' : '立即同步' }}<kbd>{{ platform }}</kbd>
        </button>
        <button type="button" class="automatic" role="switch" :aria-checked="link.auto"
          aria-label="自动上传" :disabled="busy || disabled || !!conflict" @click="setAutomatic(!link.auto)">
          <span>自动上传<small>停止编辑 3 秒后上传这份文档</small></span>
          <span class="track" aria-hidden="true"></span>
        </button>
        <footer>
          <button type="button" @click="manage"><FolderOpen :size="14" />管理 WebDAV</button>
          <button type="button" :disabled="busy || disabled" @click="show('unlink')"><Link2Off :size="14" />解除关联</button>
        </footer>
      </template>
      <template v-else>
        <p>将这份文档关联到 WebDAV，就能在其他电脑上接着编辑。</p>
        <button v-if="connected" class="primary" type="button" :disabled="busy || disabled || !online" @click="show('bind')">
          <CloudUpload :size="16" />关联当前文档
        </button>
        <button v-else class="primary" type="button" :disabled="disabled" @click="manage"><Cloud :size="16" />连接 WebDAV</button>
        <button v-if="connected" type="button" class="browse" @click="manage"><FolderOpen :size="15" />打开远端文档</button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.sync-control { min-width: 0; font: 500 12px/1.5 var(--font-sans); }
button, header, footer { display: flex; align-items: center; gap: 6px; }
button {
  min-height: 32px; white-space: nowrap; padding: 6px 8px; border: none; border-radius: 8px; background: transparent;
  color: var(--text-secondary); font: inherit; cursor: pointer;
}
button:disabled { cursor: not-allowed; opacity: .6; }
button:enabled:hover, .save-status[aria-expanded=true] { background: var(--surface-hover); color: var(--primary-strong); }
.save-status { font-size: 12px; color: var(--text-muted); }
.save-status :first-child, .symbol { color: #078363; }
.save-status svg:last-child { color: var(--text-faint); }
.pending, .pending :first-child, .working :first-child, .paused :first-child { color: var(--primary-strong); }
.warning, .warning :first-child { color: #985105; background: #fff5e5; }
@media (prefers-reduced-motion: no-preference) {
  .working :first-child { animation: rotate 1.4s linear infinite; }
}
@keyframes rotate { to { transform: rotate(360deg); } }
.sync-panel {
  position: fixed; inset: auto; margin: 0; z-index: 100; width: 304px; padding: 16px;
  border-radius: 15px; border: 1px solid var(--border); background: var(--surface); color: var(--text-primary);
  box-shadow: 0 14px 42px #19234a20, 0 3px 7px #19234a0a; overflow: auto; font-size: 13px;
}
header { gap: 11px; margin-bottom: 15px; }
header > div { min-width: 0; }
.symbol { flex: none; padding: 9px; background: #e9f9f2; border-radius: 12px; display: flex; }
strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
small { display: block; margin-top: 2px; color: var(--text-muted); font-size: 12px; font-weight: 400; }
p { margin: 0 0 13px; font-weight: 400; line-height: 1.65; color: var(--text-secondary); white-space: normal; overflow-wrap: anywhere; }
p.warning, .note { border-radius: 8px; padding: 9px 11px; font-size: 12px; }
.note { background: var(--surface-soft); }
.primary, .browse { width: 100%; justify-content: center; font-weight: 600; gap: 9px; min-height: 36px; }
.primary { background: var(--primary-strong); color: white; }
.primary:hover:enabled { background: #453fc8; color: white; }
.browse { margin-top: 6px; }
kbd { padding: 0 5px; font: 500 11px/17px var(--font-sans); color: white; border: 1px solid #ffffff66; border-radius: 4px; }
.automatic { width: calc(100% + 16px); margin: 9px -8px; text-align: left; justify-content: space-between; }
.track { padding: 3px; width: 34px; height: 20px; border-radius: 12px; background: #c5cbda; }
.track::before { display: block; content: ''; border-radius: 50%; width: 14px; height: 14px; background: white; box-shadow: 0 1px 4px #18274424; }
[aria-checked=true] .track { background: var(--primary-strong); }
[aria-checked=true] .track::before { transform: translateX(14px); }
footer { justify-content: space-between; margin: 0 -16px -10px; padding: 6px 8px 0; border-top: 1px solid var(--border); font-size: 12px; }
</style>
