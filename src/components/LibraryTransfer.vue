<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Download, FileJson, Upload, X } from '@lucide/vue'
import { workflowDescription, workflowSummary } from '../utils/libraryWorkflow'
import { planLibraryImport, type ImportMode, type LibraryFile } from '../utils/libraryFile'
import type { DocumentLibrary } from '../utils/workDocuments'

const props = defineProps<{
  library: DocumentLibrary
  incoming?: { file: LibraryFile; name: string }
  busy: boolean
  error: string
}>()
const emit = defineEmits<{ close: []; download: [withTrash: boolean, withWorkflow: boolean, withDrafts: boolean]; apply: [mode: ImportMode] }>()
const dialog = ref<HTMLDialogElement>()
const mode = ref<ImportMode>('merge')
const withTrash = ref(false)
const withWorkflow = ref(true)
const withDrafts = ref(false)
const localDrafts = computed(() => workflowSummary(props.library, true).drafts)
const confirmed = ref(false)
const workflow = computed(() => workflowSummary(props.incoming?.file.library ?? props.library, !!props.incoming || withTrash.value))
const description = computed(() => workflowDescription(workflow.value.links, workflow.value.scenarios, !props.incoming))
const plan = computed(() => props.incoming && planLibraryImport(props.library, props.incoming.file.library, mode.value))
const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', hour12: false })
const disabled = computed(() => props.busy || (mode.value === 'replace' && !confirmed.value))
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
      <p v-if="description" class="workflow">含 {{ description }}。{{ mode === 'merge' ? '重复文档会补入缺少的关联和情景，已有的同一节点关联或同名情景优先保留本地版本。' : '导入后可在主图中继续演练。' }}</p>
      <p v-if="workflow.drafts" class="workflow">含 {{ workflow.drafts }} 份 SOP 草稿。导入后在「分享与交付 → SOP 文档」点「恢复草稿」。<template v-if="mode === 'merge'">同一张图已有草稿时保留本机版本。</template></p>
      <fieldset :disabled="busy">
        <legend>导入方式</legend>
        <label>
          <input v-model="mode" type="radio" value="merge" @change="confirmed = false" />
          <span>合并到本地<small>保留已有文档。同名且内容、设置相同的文档会跳过。</small></span>
        </label>
        <label>
          <input v-model="mode" type="radio" value="replace" />
          <span>替换本地文档<small>按文件恢复文档和上次打开的位置。本地回收站会保留。</small></span>
        </label>
      </fieldset>
      <p v-if="mode === 'merge'">将新增 {{ plan.documents.length }} 份，跳过 {{ plan.skipped }} 份重复文档。</p>
      <div v-else class="warning">
        <p>本地 {{ library.documents.length }} 份文档将被替换，不会移入回收站。
          <template v-if="localDrafts">请先备份 SOP 草稿。</template>
          <button type="button" class="link" :disabled="busy" @click="emit('download', true, true, !!localDrafts)">先导出本地副本{{ localDrafts ? '（含 SOP 草稿）' : '' }}</button>
        </p>
        <label><input v-model="confirmed" type="checkbox" :disabled="busy" />我确认替换本地文档</label>
      </div>
      <p v-if="plan.trash.length">回收站将另行合并 {{ plan.trash.length }} 份文档。</p>
    </template>
    <template v-else>
      <p>将「本地文档」中的全部 {{ library.documents.length }} 份文档保存为一个 JSON 文件，包含源码、节点备注与链接、出图设置和修改时间。</p>
      <label v-if="library.trash?.length" class="optional"><input v-model="withTrash" type="checkbox" />同时导出回收站中的 {{ library.trash?.length ?? 0 }} 份文档</label>
      <label v-if="description" class="optional workflow">
        <input v-model="withWorkflow" type="checkbox" :disabled="busy" />
        <span>保留子流程关联和演练情景<small>{{ withWorkflow ? '将带走' : '将略过' }} {{ description }}{{ workflow.scenarios ? '（含已保存的上一版）' : '' }}。</small></span>
      </label>
      <p v-if="workflow.excluded && withWorkflow">有 {{ workflow.excluded }} 个关联的目标不在导出范围，这些关联不会写入文件。</p>
      <label v-if="workflow.drafts" class="optional workflow">
        <input v-model="withDrafts" type="checkbox" :disabled="busy" />
        <span>同时导出 {{ workflow.drafts }} 份 SOP 草稿<small>含负责人和操作说明，文件未加密，请妥善保管。</small></span>
      </label>
      <p>文件不包含 AI 设置、聊天记录或 WebDAV 连接信息。</p>
    </template>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <footer>
      <button type="button" autofocus :disabled="busy" @click="dialog?.close()">取消</button>
      <button v-if="incoming" type="button" :class="mode === 'merge' ? 'primary' : 'danger'" :disabled="disabled" @click="emit('apply', mode)">
        {{ mode === 'merge' ? '合并导入' : '确认替换' }}
      </button>
      <button v-else type="button" class="primary" :disabled="busy" @click="emit('download', withTrash, withWorkflow && !!description, withDrafts && !!workflow.drafts)">下载 JSON</button>
    </footer>
  </dialog>
</template>

<style scoped>
.library-transfer { width: min(468px, 92vw); max-height: 92dvh; overflow-y: auto; padding: 22px; }
.workflow { background: #f2f5ff; padding: 12px; border-radius: 10px; color: var(--primary-strong); }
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
fieldset label, .optional { border-radius: 10px; border: var(--line); padding: 12px; }
fieldset label:has(:checked) { border-color: #9390f9; background: #f6f6ff; color: var(--primary-strong); }
input { margin: 0; accent-color: var(--primary-strong); }
.warning { background: #fff6ef; padding: 10px 12px; margin-top: 12px; border-radius: 10px; }
.warning p { margin: 0; color: #914326; }
.error { color: #b82942; }
footer { justify-content: flex-end; margin-top: 18px; }
button { border-radius: 8px; background: white; border: var(--line-strong); padding: 8px 14px; cursor: pointer; font: 550 13px var(--font-sans); color: var(--text-secondary); }
.icon { padding: 6px; border: 0; }
.link { display: inline; padding: 0; border: 0; color: var(--primary-strong); background: transparent; }
.primary, .danger { background: var(--primary-strong); color: white; border-color: transparent; }
.danger { background: #b82942; }
button:hover:enabled { filter: brightness(.93); }
button:disabled { opacity: .5; cursor: not-allowed; }
</style>
