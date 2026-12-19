<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Download, FileJson, Upload, X } from '@lucide/vue'
import { planLibraryImport, type ImportMode, type LibraryFile } from '../utils/libraryFile'
import type { DocumentLibrary } from '../utils/workDocuments'

const props = defineProps<{
  library: DocumentLibrary
  incoming?: { file: LibraryFile; name: string }
  busy: boolean
  error: string
}>()
const emit = defineEmits<{ close: []; download: [withTrash: boolean]; apply: [mode: ImportMode] }>()
const dialog = ref<HTMLDialogElement>()
const mode = ref<ImportMode>('merge')
const withTrash = ref(false)
const confirmed = ref(false)
const plan = computed(() => props.incoming && planLibraryImport(props.library, props.incoming.file.library, mode.value))
const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', hour12: false })
const disabled = computed(() => props.busy || !!plan.value?.problem || (mode.value === 'replace' && !confirmed.value))
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" class="library-transfer" aria-labelledby="transfer-title" @cancel="busy && $event.preventDefault()" @close="emit('close')">
    <header>
      <span class="symbol"><Upload v-if="incoming" :size="19" /><Download v-else :size="19" /></span>
      <h3 id="transfer-title">{{ incoming ? '导入全部文档' : '导出全部文档' }}</h3>
      <button type="button" class="icon" aria-label="关闭" :disabled="busy" @click="dialog?.close()"><X :size="18" /></button>
    </header>
    <template v-if="incoming && plan">
      <div class="summary">
        <FileJson :size="22" />
        <div><strong :title="incoming.name">{{ incoming.name }}</strong>
          <small>{{ incoming.file.library.documents.length }} 份文档 · 回收站 {{ incoming.file.library.trash?.length ?? 0 }} 份 · {{ time.format(new Date(incoming.file.exportedAt)) }}</small>
        </div>
      </div>
      <fieldset :disabled="busy">
        <legend>导入方式</legend>
        <label>
          <input v-model="mode" type="radio" value="merge" @change="confirmed = false" />
          <span>合并到本地<small>保留已有文档。同名且内容、设置相同的文档会跳过。</small></span>
        </label>
        <label>
          <input v-model="mode" type="radio" value="replace" />
          <span>替换我的文档<small>按文件恢复文档和上次打开的位置。本地回收站会保留。</small></span>
        </label>
      </fieldset>
      <p v-if="mode === 'merge'">将新增 {{ plan.documents.length }} 份，跳过 {{ plan.skipped }} 份重复文档。</p>
      <div v-else class="warning">
        <p>本地 {{ library.documents.length }} 份文档将被替换，不会移入回收站。
          <button type="button" class="link" :disabled="busy" @click="emit('download', true)">先导出本地副本</button>
        </p>
        <label><input v-model="confirmed" type="checkbox" :disabled="busy" />我确认替换本地文档</label>
      </div>
      <p v-if="plan.trash.length">回收站将另行合并 {{ plan.trash.length }} 份文档。</p>
    </template>
    <template v-else>
      <p>将「我的文档」中的全部 {{ library.documents.length }} 份文档保存为一个 JSON 文件，包含源码、出图设置和修改时间。</p>
      <label class="optional"><input v-model="withTrash" type="checkbox" />同时导出回收站中的 {{ library.trash?.length ?? 0 }} 份文档</label>
      <p>文件不包含 AI 设置、聊天记录或 WebDAV 连接信息。</p>
    </template>
    <p v-if="plan?.problem || error" class="error" role="alert">{{ plan?.problem || error }}</p>
    <footer>
      <button type="button" autofocus :disabled="busy" @click="dialog?.close()">取消</button>
      <button v-if="incoming" type="button" :class="mode === 'merge' ? 'primary' : 'danger'" :disabled="disabled" @click="emit('apply', mode)">
        {{ mode === 'merge' ? '合并导入' : '确认替换' }}
      </button>
      <button v-else type="button" class="primary" :disabled="busy" @click="emit('download', withTrash)">下载 JSON</button>
    </footer>
  </dialog>
</template>

<style scoped>
.library-transfer { width: min(468px, 92vw); max-height: 92dvh; overflow-y: auto; padding: 22px; }
header, .summary, label, footer, button { display: flex; align-items: center; gap: 10px; }
h3 { font-size: 17px; margin: 0 auto 0 0; }
header { margin-bottom: 16px; }
.symbol { display: grid; place-content: center; width: 34px; height: 34px; border-radius: 10px; color: var(--primary-strong); background: #eeefff; }
.summary { border-radius: 10px; background: var(--surface-soft); padding: 12px; }
.summary svg { color: var(--primary-strong); flex: none; }
.summary div { min-width: 0; }
.summary strong { display: block; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
small { display: block; margin-top: 4px; font-size: 12px; color: var(--text-muted); line-height: 1.55; font-weight: 400; }
p { color: var(--text-secondary); font-size: 13px; line-height: 1.65; margin: 12px 0 0; overflow-wrap: anywhere; }
fieldset { margin: 16px 0 0; border: 0; padding: 0; }
legend { padding: 0; font-weight: 600; }
label { cursor: pointer; font-weight: 550; margin-top: 8px; }
fieldset label, .optional { border-radius: 10px; border: 1px solid var(--border); padding: 12px; }
fieldset label:has(:checked) { border-color: #9390f9; background: #f6f6ff; color: var(--primary-strong); }
input { margin: 0; accent-color: var(--primary-strong); }
.warning { background: #fff6ef; padding: 10px 12px; margin-top: 12px; border-radius: 10px; }
.warning p { margin: 0; color: #914326; }
.error { color: #b82942; }
footer { justify-content: flex-end; margin-top: 18px; }
button { border-radius: 8px; background: white; border: 1px solid var(--border-strong); padding: 8px 14px; cursor: pointer; font: 550 13px var(--font-sans); color: var(--text-secondary); }
.icon { padding: 6px; border: 0; }
.link { display: inline; padding: 0; border: 0; color: var(--primary-strong); background: transparent; }
.primary, .danger { background: var(--primary-strong); color: white; border-color: transparent; }
.danger { background: #b82942; }
button:hover:enabled { filter: brightness(.93); }
button:disabled { opacity: .5; cursor: not-allowed; }
</style>
