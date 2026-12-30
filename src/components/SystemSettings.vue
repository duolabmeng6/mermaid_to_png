<script lang="ts">
type Tab = 'local' | 'dav' | 'ai'
export type SettingsEntry = Tab | 'connect' | 'bind' | 'cloud' | 'picker'
export type SettingsDestination = 'local' | 'dav' | 'bind' | 'cloud' | 'unlink' | 'compare' | 'export' | 'picker'
</script>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Cloud, Download, FolderOpen, HardDrive, Settings, Sparkles, X } from '@lucide/vue'
import type { WorkDocuments } from '../composables/useWorkDocuments'
import type { DavSync } from '../composables/useDavSync'
import type { DavConfig } from '../composables/useDavConfig'
import type { AiSettings as AssistantSettings } from '../utils/aiConnection'
import AiSettings from './AiSettings.vue'
import DavSettings from './DavSettings.vue'

const props = defineProps<{
  entry: SettingsEntry
  sync: DavSync
  configSync: DavConfig
  documents: WorkDocuments
  ai: AssistantSettings | null
  disabled: boolean
}>()
const emit = defineEmits<{ close: [destination?: SettingsDestination]; saved: [settings: AssistantSettings | null] }>()
const tabs = {
  local: { name: '本地存储', icon: HardDrive, caption: '此浏览器中的文档与离线备份' },
  dav: { name: 'WebDAV 同步', icon: Cloud, caption: '在不同电脑上同步文档和系统配置' },
  ai: { name: 'AI 助手', icon: Sparkles, caption: '配置模型服务和系统提示词' },
}
const dialog = ref<HTMLDialogElement>()
const tab = ref<Tab>(props.entry === 'local' || props.entry === 'ai' ? props.entry : 'dav')
const { listedLibrary: library, status, temporary, writing, importing } = props.documents
const { connection, online } = props.sync
const linked = computed(() => library.value.documents.filter(doc => doc.sync).length)
const librarySize = computed(() => {
  if (!library.value.documents.length && !library.value.trash?.length) return '0 B'
  const bytes = new Blob([JSON.stringify(library.value)]).size
  return bytes < 1024 ** 2 ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1024 ** 2).toFixed(1) + ' MiB'
})
const aiRevision = ref(0)
const busy = computed(() => props.disabled || writing.value || importing.value)
let destination: SettingsDestination | undefined

function close(action?: SettingsDestination) {
  destination = action
  dialog.value?.close()
}
function connected() {
  if (props.entry === 'connect') close()
  if (props.entry === 'bind' || props.entry === 'cloud' || props.entry === 'picker') close(props.entry)
}
function saved(value: AssistantSettings | null) {
  emit('saved', value)
  close()
}
watch(() => props.ai, () => { aiRevision.value++ })
onMounted(() => {
  const modal = dialog.value!
  modal.showModal()
  if (props.entry === 'connect' || props.entry === 'bind' || props.entry === 'cloud' || props.entry === 'picker') {
    const input = modal.querySelector<HTMLInputElement>('.dav-settings input[type=url]')
    const field = input?.value ? modal.querySelector<HTMLInputElement>('#dav-password') : input
    field?.focus()
  } else modal.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
})
</script>

<template>
  <dialog ref="dialog" class="system-settings" aria-labelledby="system-title" @close="emit('close', destination)">
    <nav aria-label="设置分类">
      <h2 id="system-title"><Settings :size="19" />系统设置</h2>
      <button v-for="(section, key) in tabs" :key="key" type="button" :aria-pressed="tab === key" @click="tab = key">
        <component :is="section.icon" :size="17" aria-hidden="true" />{{ section.name }}
      </button>
    </nav>
    <section aria-labelledby="settings-section">
      <header>
        <div>
          <h3 id="settings-section">{{ tabs[tab].name }}</h3>
          <p>{{ tabs[tab].caption }}</p>
        </div>
        <span v-if="tab === 'dav'" class="status" role="status" :class="{ connected: connection && sync.canRequest.value && !sync.directory.retrying.value, reconnecting: online && sync.directory.retrying.value }">
          {{ !online ? '离线' : sync.directory.retrying.value ? (sync.directory.restoring.value ? '正在重连' : '等待重连')
            : sync.directory.restoring.value ? '正在连接' : connection ? '已连接' : '未连接' }}
        </span>
        <button type="button" class="close" aria-label="关闭设置" @click="close()"><X :size="18" /></button>
      </header>
      <template v-if="tab === 'local'">
        <div class="local-settings">
          <div class="storage-title"><HardDrive :size="18" /><strong>{{ temporary ? '临时文档' : '本地文档' }}</strong>
            <span>共 {{ library.documents.length }} 份</span>
          </div>
          <dl class="counts">
            <div><dt>仅本地</dt><dd>{{ library.documents.length - linked }}</dd></div>
            <div><dt>已关联 WebDAV</dt><dd>{{ linked }}</dd></div>
            <div><dt>回收站</dt><dd>{{ library.trash?.length ?? 0 }}</dd></div>
          </dl>
          <p>文档库大小约 {{ librarySize }}，含回收站。文档不限份数，可用空间由浏览器决定。</p>
          <div class="description">
            <strong>本地自动保存</strong>
            <p v-if="status === '已保存'">文档自动保存在此浏览器。断开 WebDAV 后仍可编辑，重连原目录后可继续同步。</p>
            <p v-else :class="{ warning: library.documents.length }" role="status">{{ status }}</p>
          </div>
          <div class="description">
            <strong>离线备份</strong>
            <p>清除浏览器数据或更换电脑前，请导出全部文档。备份包含源码和出图设置，不含账号、密码或同步关联。</p>
          </div>
        </div>
        <footer>
          <button type="button" :disabled="busy || !library.documents.length" @click="close('export')"><Download :size="15" />导出全部文档</button>
          <button type="button" class="primary" :disabled="busy" @click="close('local')"><FolderOpen :size="15" />管理本地文档</button>
        </footer>
      </template>
      <DavSettings v-show="tab === 'dav'" :active="tab === 'dav'" :sync="sync" :config-sync="configSync" :disabled="busy"
        :has-links="!!linked" :can-link="!temporary && status === '已保存'" @navigate="close" @connected="connected" />
      <AiSettings v-show="tab === 'ai'" :key="aiRevision" :active="tab === 'ai'" :settings="ai"
        :cloud="configSync.link.value.automatic" :include-key="configSync.link.value.includeKey" @saved="saved" />
    </section>
  </dialog>
</template>

<style scoped>
.system-settings {
  width: min(806px, 95vw); height: min(616px, 100dvh - 48px); padding: 0;
  font: 13px var(--font-sans); overflow: hidden;
}
.system-settings[open] { display: grid; grid-template-columns: 190px minmax(0, 1fr); }
nav { background: var(--surface-soft); padding: 24px 13px; border-right: var(--line); }
h2, header, button, .status, .storage-title, footer { display: flex; align-items: center; gap: 9px; }
h2 { padding: 0 12px; margin: 0 0 31px; font-size: 17px; }
h2 svg, .storage-title svg { color: var(--primary-strong); }
button { font: 550 13px var(--font-sans); color: var(--text-secondary); border: none; border-radius: 9px; background: none; cursor: pointer; }
nav button { width: 100%; gap: 11px; padding: 12px; margin-bottom: 5px; }
button:hover:enabled { background: var(--surface-hover); color: var(--primary-strong); }
button:disabled { opacity: .6; cursor: default; }
nav button[aria-pressed=true] { color: #4845ca; background: #e9eaff; font-weight: 650; }
section { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
header { padding: 18px 21px 16px 26px; border-bottom: var(--line); gap: 15px; }
header div { margin-right: auto; }
h3 { font-size: 17px; margin: 0 0 4px; }
p { font-size: 12px; line-height: 1.7; color: var(--text-muted); margin: 0; }
.status { background: var(--surface-hover); color: var(--text-muted); padding: 4px 9px; border-radius: 7px; font-size: 12px; gap: 6px; }
.status::before { content: ''; background: currentColor; width: 6px; height: 6px; border-radius: 50%; }
.reconnecting { color: #92400e; background: #fff6e9; }
.connected { color: #087556; background: #e9f8f1; }
.close { width: 32px; height: 32px; justify-content: center; }
.local-settings { padding: 27px; overflow: auto; }
.storage-title { font-size: 14px; }
.storage-title span { margin-left: auto; font-size: 13px; color: var(--text-secondary); }
.counts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 15px 0 12px; }
.counts div { background: var(--surface-soft); padding: 13px 16px; border-radius: 10px; }
dt { color: var(--text-muted); font-size: 12px; }
dd { font-size: 21px; font-weight: 650; margin: 5px 0 0; }
.description { margin-top: 26px; padding-top: 22px; border-top: var(--line); }
.description p { margin-top: 7px; text-wrap: pretty; font-size: 13px; }
.warning { color: #985105; }
.system-settings :deep(footer) { justify-content: flex-end; padding: 16px 26px; border-top: var(--line); }
.system-settings :deep(:not(.prompt-editor) > footer) { margin-top: auto; }
.system-settings :deep(button.primary) { color: white; background: var(--primary-strong); border-color: var(--primary-border, var(--primary-strong)); }
.system-settings :deep(button.primary:hover:enabled) { color: white; background: #413fc5; }
footer button { padding: 0 14px; height: 36px; border: var(--line-strong); font-size: 12.5px; }
</style>
