<script setup lang="ts">
import { computed, nextTick, watch } from 'vue'
import {
  History, ChevronDown, Cloud, CloudUpload, FolderOpen, HardDrive, LoaderCircle, RefreshCw, Settings2, Split,
} from '@lucide/vue'
import StorageBadge from './StorageBadge.vue'
import AutoUploadSwitch from './AutoUploadSwitch.vue'
import DavAddress from './DavAddress.vue'
import { useFloatingPanel } from '../composables/useFloatingPanel'
import type { DavSync } from '../composables/useDavSync'
import { MARKDOWN_EXTENSION } from '../utils/davMarkdown'

const props = defineProps<{ sync: DavSync; status: string; disabled: boolean; invalid: boolean }>()
const emit = defineEmits<{ versions: []; cloud: []; manage: []; settings: []; show: [action: 'bind' | 'compare'] }>()
const { link, active, connected, connection, busy, saving, stateOf, error, conflict, online, save, setAutomatic, directory } = props.sync
const { id, trigger, panel, open, close, native } = useFloatingPanel()
const platform = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ S' : 'Ctrl S'
const time = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', second: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
const { restoring, retrying, retryText, canRequest } = directory
// An unverified first upload keeps its explicit verification action.
const showReconnect = computed(() => retrying.value && !conflict.value &&
  (link.value ? !connection.value || connected.value : !error.value))
const waiting = computed(() => active.value?.pendingUpload)
const action = computed(() => {
  if (showReconnect.value) return restoring.value ? { label: '重连中…', icon: LoaderCircle } : { label: '立即重连', icon: RefreshCw }
  if (restoring.value) return { label: '连接中…', icon: LoaderCircle }
  if (saving.value && !link.value) return { label: active.value?.uploadReceipt ? '核对中…' : '上传中…', icon: LoaderCircle }
  if (waiting.value && !online.value) return { label: '等待联网', icon: Cloud }
  if (waiting.value && !connected.value) return { label: connection.value ? '切换连接' : '重新连接', icon: Cloud }
  if (active.value?.restoreHint) return { label: '另存至云端', icon: CloudUpload }
  if (!link.value) return { label: error.value ? '重试保存' : '保存至云端', icon: CloudUpload }
  if (!connected.value) return { label: connection.value ? '切换连接' : '重新连接', icon: Cloud }
  if (link.value.holdEmpty) return { label: '保存到本地', icon: HardDrive }
  if (conflict.value) return { label: '处理冲突', icon: Split }
  return { label: error.value ? '重试同步' : '立即同步', icon: RefreshCw }
})
const hint = computed(() => {
  if (active.value?.uploadReceipt) return '已上传，连接原目录后核对文件。内容一致才会开启自动同步。'
  if (waiting.value) return '仅在连接原 WebDAV 目录和账号后上传。点击保存状态可以取消。'
  if (!online.value) return '联网后可继续同步'
  if (showReconnect.value) return 'WebDAV 暂时不可用，' + retryText.value
  if (active.value?.restoreHint) return '保存为云端新文件。要继续同步原文件，请先核对原云端文件。'
  if (!link.value) return connection.value ? '上传至 ' + connection.value.base + ' 并开启自动同步' : '先连接 WebDAV，再确认保存此文档'
  if (!connected.value) return '连接原来的 WebDAV 账号和目录'
  return link.value.name + ' · 上次同步 ' + time.format(new Date(link.value.syncedAt))
})
const detail = computed(() => {
  if (link.value?.holdEmpty) return '云端保留原稿'
  if (waiting.value) return !online.value ? '已保存在本机' : error.value ? '本地文档已保留' : ''
  if (!online.value) return !link.value && connection.value ? '离线 · 仅本地' : ''
  if (showReconnect.value) return restoring.value ? '本地文档已保留' : retryText.value
  if (restoring.value) return ''
  if (active.value?.restoreHint) return ''
  if (!link.value) return !connection.value ? '' : saving.value ? '等待云端确认' : error.value ? '本地文档已保留' : '上传后自动同步'
  if (!connected.value || error.value || conflict.value) return '本地文档已保留'
  if (saving.value) return '已保存到本地'
  if (link.value.dirty) return link.value.auto ? '3 秒后自动上传' : '按 ' + platform + ' 同步'
  if (props.invalid && stateOf(active.value).kind === 'synced') return '暂时无法出图'
  return (link.value.auto ? '自动同步' : '手动同步') + ' · ' + clock.format(new Date(link.value.syncedAt))
})
function cloudAction() {
  close()
  if (showReconnect.value) directory.retryNow()
  else if (waiting.value && !connected.value) emit('settings')
  else if (!link.value) emit('cloud')
  else if (!connected.value) emit('settings')
  else if (conflict.value) emit('show', 'compare')
  else void save()
}
const state = computed(() => {
  if (props.status.startsWith('示例')) return { kind: 'local' as const, title: props.status }
  if (props.status !== '已保存') return { kind: 'working' as const, title: props.status }
  const storage = stateOf(!link.value && saving.value ? undefined : active.value)
  return props.invalid && storage.kind === 'synced' ? { ...storage, title: '源码已同步' } : storage
})
watch(() => active.value?.id, () => close())
async function focusPanel() {
  trigger.value?.focus()
  open.value = true
  await nextTick()
  panel.value?.querySelector<HTMLButtonElement>(':scope > button:enabled, footer button:enabled')?.focus()
}
function manage() { close(); emit('manage') }
function configure() { close(true); emit('settings') }
function show(action: 'bind' | 'compare') { close(true); emit('show', action) }
</script>

<template>
  <div class="sync-control" @keydown.esc.stop.prevent="close(true)">
    <button type="button" class="cloud-action" :class="{ primary: connected && !link && !active?.restoreHint && online && !showReconnect, attention: conflict || error && !showReconnect }"
      :disabled="disabled || saving || !canRequest" :title="hint" :aria-description="hint" @click="cloudAction">
      <component :is="action.icon" :size="16" aria-hidden="true" :class="{ spinning: action.icon === LoaderCircle }" />{{ action.label }}
    </button>
    <button ref="trigger" type="button" class="save-status" :class="state.kind"
      :aria-expanded="open" :aria-controls="open ? id : undefined" aria-haspopup="dialog"
      title="保存与同步" @click="open = !open" @keydown.down.prevent="focusPanel">
      <span role="status">
        <StorageBadge :state="state" />
        <small v-if="detail" :aria-hidden="showReconnect || undefined">{{ detail }}</small>
      </span>
      <ChevronDown :size="13" aria-hidden="true" />
    </button>
    <div v-if="open" :id="id" ref="panel" class="sync-panel" :popover="native ? 'auto' : undefined"
      role="dialog" aria-label="保存与同步">
      <header>
        <div class="symbol"><Cloud v-if="link" :size="20" /><HardDrive v-else :size="20" /></div>
        <div>
          <strong :title="link?.name">{{ link ? active?.title : '本地自动保存' }}</strong>
          <small v-if="link && active?.title !== link.name.slice(0, -MARKDOWN_EXTENSION.length)" :title="link.name">远端文件名 {{ link.name }}</small>
          <small>{{ link ? '上次同步 ' + time.format(new Date(link.syncedAt)) : '修改会自动保存在当前浏览器中' }}</small>
        </div>
      </header>
      <div class="local-record">
        <div>
          <strong>当前浏览器</strong>
          <small v-if="active && status === '已保存'">本地更新 {{ time.format(new Date(active.updatedAt)) }}</small>
          <small v-else>{{ status }}</small>
        </div>
        <button type="button" :disabled="disabled" @click="close(true); emit('versions')"><History :size="14" />查看版本</button>
      </div>
      <p v-if="invalid" class="note">当前源码有误，保存的草稿可能无法出图。可查看版本历史。</p>
      <DavAddress v-if="connected && connection" :address="connection.base" compact />
      <template v-if="waiting">
        <p v-if="error" role="alert" class="warning">{{ error }}</p>
        <p v-else-if="connection && !connected" class="warning">当前目录或账号与创建时不同，文档不会上传到这里。</p>
        <p v-else-if="active?.uploadReceipt" class="note">已上传「{{ active.uploadReceipt.name }}」。连接原目录后会核对内容，确认一致才会继续同步。</p>
        <p v-else class="note">已保存到本地。连接原来的账号和目录后会上传最新内容，后续自动同步。</p>
        <button v-if="online && !connected" type="button" class="primary" @click="configure">
          <Cloud :size="15" />连接原 WebDAV 目录
        </button>
        <button v-if="online && connected && error" type="button" class="primary" :disabled="busy || disabled || !canRequest"
          @click="show('bind')"><CloudUpload :size="15" />选择云端文件名</button>
        <button type="button" :disabled="busy || disabled" @click="sync.cancelUpload(active!.id)">{{ active?.uploadReceipt ? '取消核对，保留两端文件' : '取消待上传' }}</button>
      </template>
      <template v-else-if="showReconnect">
        <p class="warning">本地文档已保留。{{ retryText }}<br />恢复后会继续同步已开启自动上传的文档。</p>
        <button v-if="!connection" type="button" @click="configure"><Settings2 :size="14" />重连设置</button>
      </template>
      <template v-else-if="link">
        <p v-if="link.holdEmpty" class="warning">空稿仅存本地。继续输入后恢复原同步方式。</p>
        <p v-else-if="!online" class="note">本机改动已保留。联网后可继续同步。</p>
        <p v-else-if="!connected" class="note">{{ connection ? '当前连接与文档不匹配，请切换回原来的目录和账号。' : '请重新连接原来的 WebDAV 目录和账号。' }}</p>
        <p v-else-if="conflict" class="warning">两端都有新改动，已暂停同步。请选择要保留的版本。</p>
        <p v-else-if="error" class="warning">{{ error }} 本机文档已保留。</p>
        <button v-if="online && !connected" class="primary" type="button" @click="configure"><Cloud :size="15" />{{ connection ? '切换 WebDAV 连接' : '连接 WebDAV' }}</button>
        <button v-else-if="conflict" class="primary" type="button" :disabled="busy || disabled || !canRequest" @click="show('compare')">
          <Split :size="15" />比较两个版本
        </button>
        <AutoUploadSwitch v-else-if="connected && !link.holdEmpty" :enabled="link.auto" :disabled="busy || disabled" @change="setAutomatic">
          {{ link.auto ? '停止编辑 3 秒后自动同步' : '点「立即同步」或按 ' + platform + ' 同步' }}
        </AutoUploadSwitch>
      </template>
      <template v-else>
        <p v-if="error" role="alert" class="warning">{{ error }}</p>
        <p v-if="active?.restoreHint">这份恢复稿仅存在本地。可在顶部核对原文件，或在这里另存为新的云端文件。</p>
        <p v-else-if="!online">这份文档只存本地。联网后如需同步，请点「保存至云端」。</p>
        <p v-else-if="connected">「保存至云端」会自动同步后续修改。需要自定义云端文件名时，点「关联当前文档」。</p>
        <p v-else>连接自己的 WebDAV 目录后，可以在其他电脑上接着编辑。</p>
        <button v-if="connected" class="primary" type="button" :disabled="busy || disabled || !canRequest" @click="show('bind')">
          <CloudUpload :size="16" />{{ active?.restoreHint ? '另存至云端' : '关联当前文档' }}
        </button>
        <button v-else class="primary" type="button" :disabled="disabled" @click="configure"><Cloud :size="16" />连接 WebDAV</button>
      </template>
      <footer v-if="connection">
        <button type="button" @click="manage"><FolderOpen :size="14" />打开远端文档</button>
        <button type="button" @click="configure"><Settings2 :size="14" />同步设置</button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.sync-control { display: flex; align-items: center; flex: none; gap: 6px; font: 500 12px/1.5 var(--font-sans); }
button, header, footer { display: flex; align-items: center; gap: 6px; }
button {
  min-height: 32px; white-space: nowrap; padding: 6px 8px; border: none; border-radius: 8px; background: transparent;
  color: var(--text-secondary); font: inherit; cursor: pointer;
}
button:disabled { cursor: not-allowed; opacity: .6; }
button:enabled:hover, .save-status[aria-expanded=true] { background: var(--surface-hover); color: var(--primary-strong); }
.cloud-action {
  height: 34px; min-width: 111px; padding: 0 11px; justify-content: center;
  border: 1px solid var(--border-strong); color: var(--primary-strong);
  font-size: 13px; font-weight: 600;
}
.cloud-action.attention:enabled { color: #af2642; background: #fff2f4; border-color: #f5ccd4; }
.save-status { min-height: 36px; font-size: 12px; padding: 3px 6px; color: var(--text-muted); }
.save-status span[role=status] { display: grid; text-align: left; gap: 1px; }
.save-status small { margin: 0 0 0 21px; font-size: 11px; line-height: 14px; color: var(--text-muted); }
@media (prefers-reduced-motion: no-preference) {
  .spinning { animation: spin 1s linear infinite; }
}
@keyframes spin { to { transform: rotate(360deg); } }
.symbol { color: var(--primary-strong); }
.save-status > svg { color: var(--text-faint); }
.warning { color: #985105; background: #fff5e5; }
.sync-panel {
  position: fixed; inset: auto; margin: 0; z-index: 100; width: 304px; padding: 16px;
  border-radius: 15px; border: 1px solid var(--border); background: var(--surface); color: var(--text-primary);
  box-shadow: 0 14px 42px #19234a20, 0 3px 7px #19234a0a; overflow: auto; font-size: 13px;
}
.local-record { display:flex; align-items:center; justify-content:space-between; padding:10px; margin-bottom:12px; border-radius:10px; background:var(--surface-soft); }
.local-record button { color:var(--primary-strong); font-size:12px; }
.local-record strong { font-size:12px; }
header { gap: 11px; margin-bottom: 15px; }
header > div { min-width: 0; }
.symbol { flex: none; padding: 9px; background: #eeefff; border-radius: 12px; display: flex; }
strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
small { display: block; margin-top: 2px; color: var(--text-muted); font-size: 12px; font-weight: 400; }
p { margin: 0 0 13px; font-weight: 400; line-height: 1.65; color: var(--text-secondary); white-space: normal; overflow-wrap: anywhere; }
p.warning, .note { border-radius: 8px; padding: 9px 11px; font-size: 12px; }
.note { background: var(--surface-soft); }
.sync-panel .primary { width: 100%; justify-content: center; font-weight: 600; gap: 9px; min-height: 36px; }
.primary { background: var(--primary-strong); color: white; }
.primary:hover:enabled { background: #453fc8; color: white; }
.automatic { padding: 9px; background: var(--surface-soft); }
footer { justify-content: space-between; margin: 12px -16px -10px; padding: 6px 8px 0; border-top: 1px solid var(--border); font-size: 12px; }
</style>
