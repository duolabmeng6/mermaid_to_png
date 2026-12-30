<script setup lang="ts">
import { plainDiagram } from '../utils/plainDiagram'
import { computed, nextTick, onMounted, ref } from 'vue'
import { ArrowLeft, History, ShieldCheck, X } from '@lucide/vue'
import type { WorkDocuments } from '../composables/useWorkDocuments'
import type { DiagramExample } from '../types/diagram'
import { syncPreview } from '../utils/syncPreview'
import { pairedFlows } from '../utils/flowChanges'
import FlowComparison from './FlowComparison.vue'
import SourceCanvas from './SourceCanvas.vue'
import SourcePreview from './SourcePreview.vue'
import { REVISION_LIMIT } from '../utils/workDocuments'

const props = defineProps<{
  action: DiagramExample | 'clear' | 'history'
  documents: WorkDocuments
  source: string
  count: number
  canvas?: boolean
}>()
const emit = defineEmits<{ close: []; gallery: []; done: [message: string] }>()
const dialog = ref<HTMLDialogElement>()
const cancel = ref<HTMLButtonElement>()
const doc = props.documents.active.value!
const original = props.source
const mode = props.action
const example = typeof mode === 'object' ? mode : undefined
const converted = example?.id.startsWith('plain-')
const history = doc.revisions ?? []
const selected = ref(0)
const draft = ref(example?.code ?? '')
const candidate = computed(() => mode === 'clear' ? '' : example ? draft.value : history[selected.value]?.code ?? '')
const visual = ref(mode === 'history' && !!props.canvas)
const allImages = ref(false)
const pairs = computed(() => visual.value ? pairedFlows(original, candidate.value) : [])
const comparison = computed(() => [
  { label: '当前源码', code: original, other: candidate.value, note: '原文未修改' },
  { label: '历史源码', code: candidate.value, other: original, note: '恢复后仍为原文' },
].map(({ label, code, other, note }) => {
  const draft = visual.value && plainDiagram(code)
  return { label, code: draft ? draft.code : code, preview: syncPreview(code, other, 'full'),
    heading: draft ? '文字预览 · ' + note : label + (visual.value ? '预览 · 使用当前排版' : '') }
}))
const confirming = ref(mode === 'clear')
const busy = ref(false)
const warning = ref('')
const title = computed(() => mode === 'clear' ? '清空文档内容' : confirming.value ?
  (example ? '替换整份文档' : '恢复此版本') : example ? converted ? '转换预览 · ' + example.name : '试用示例 · ' + example.name : '版本历史')
const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium', hour12: false })
onMounted(() => dialog.value?.showModal())
async function finish(kind: 'copy' | 'pin' | 'replace') {
  if (busy.value) return
  busy.value = true
  try {
    const reason = kind === 'pin' ? '手动保存' : converted ? '文字转换前' : example ? '替换示例前' : mode === 'clear' ? '清空前' : '恢复版本前'
    const ok = kind === 'copy'
      ? await props.documents.createFromDiagram(candidate.value, example ? example.name + (converted ? '' : '示例') : doc.title + ' 历史副本')
      : await props.documents.revise(doc.id, original, reason, kind === 'pin' ? undefined : candidate.value)
    if (!ok) {
      warning.value = props.documents.saved.value ? '原稿已变化，请重新打开后核对。' : props.documents.status.value
      return
    }
    dialog.value?.close()
    emit('done', kind === 'copy' ? '已另存为本地文档，原稿未修改' : kind === 'pin' ?
      '当前源码已存入版本历史' : '已更新文档，可在「版本」中找回原稿')
  } finally { busy.value = false }
}
async function confirmChange() {
  confirming.value = true
  await nextTick()
  cancel.value?.focus()
}
function back() {
  if (confirming.value && mode !== 'clear') confirming.value = false
  else dialog.value?.close()
}
</script>

<template>
  <dialog class="source-dialog" :class="{ compact: confirming, comparing: mode === 'history' && history.length && !confirming }" ref="dialog" aria-labelledby="source-title"
    @cancel.prevent="!busy && back()" @close="emit('close')">
    <header>
      <h2 id="source-title">{{ title }}</h2>
      <button type="button" class="close" aria-label="关闭窗口" :disabled="busy" @click="dialog?.close()"><X :size="18"/></button>
    </header>
    <main v-if="confirming">
      <p>将{{ mode === 'clear' ? '清空' : '替换' }}「<strong>{{ doc.title }}</strong>」的全部源码<span v-if="count > 1">，包括 {{ count }} 张图和正文</span>。</p>
      <p v-if="doc.sync" class="cloud">已关联 WebDAV，{{ doc.sync.auto ? '这次修改将自动同步到云端。' : '下次同步时云端内容也会改变。' }}</p>
      <p class="safe"><ShieldCheck :size="17"/> 操作前会保留当前源码，可从「版本」找回。</p>
    </main>
    <main v-else-if="example">
      <p class="hint">临时草稿 · 可直接试改。关闭后丢弃，不会改动原稿或上传到云端。</p>
      <div class="columns">
        <textarea v-model="draft" aria-label="试用示例源码" spellcheck="false" />
        <SourceCanvas :code="draft" :settings="doc.settings" label="示例预览" empty="输入示例源码" />
      </div>
    </main>
    <main v-else>
      <p class="hint">「{{ doc.title }}」的最近 {{ REVISION_LIMIT }} 份不同源码，仅保留在{{ documents.temporary.value ? '当前页面' : '此浏览器' }}。不含排版设置，不随文档导出或同步。</p>
      <div v-if="history.length" class="columns versions">
        <div class="entries">
          <button v-for="(item, i) in history" :key="i" :aria-pressed="selected === i" @click="selected = i">
            <strong>{{ item.reason }}</strong><span>{{ time.format(Date.parse(item.at)) }}</span>
          </button>
        </div>
        <div class="comparison">
          <div class="comparison-note" role="status">
            <template v-if="visual && candidate !== original">
              <strong>当前图 → 恢复后</strong>
              <span>确认恢复将替换整份文档</span>
            </template>
            <template v-else-if="comparison[0].preview.line">
              <strong>首处差异在第 {{ comparison[0].preview.line }} 行</strong>
              <span>恢复时会用右侧版本替换当前源码</span>
            </template>
            <span v-else>与当前源码相同</span>
            <button v-if="pairs.length" type="button" class="compare-mode" @click="allImages = !allImages">
              {{ allImages ? '标注图形差异' : '查看所有原图' }}
            </button>
            <button type="button" class="compare-mode" :aria-pressed="visual" @click="visual = !visual">
              {{ visual ? '返回源码对比' : '对比图形' }}
            </button>
          </div>
          <FlowComparison v-if="pairs.length && !allImages" :pairs="pairs" :settings="doc.settings" after-title="恢复后" />
          <template v-else>
            <section v-for="side in comparison" :key="side.label">
              <h3>{{ side.heading }}</h3>
              <SourceCanvas v-if="visual" :code="side.code" :settings="doc.settings" :label="side.label + '预览'" empty="此版本为空" />
              <SourcePreview v-else :preview="side.preview" :aria-label="side.label" />
            </section>
          </template>
        </div>
      </div>
      <div v-else class="empty"><History :size="32"/>还没有保存的版本。清空或替换前会自动保留一份。</div>
    </main>
    <p v-if="warning" class="warning" role="alert">{{ warning }}</p>
    <footer>
      <button v-if="example && !converted && !confirming" class="browse" type="button" :disabled="busy"
        @click="dialog?.close(); emit('gallery')"><ArrowLeft :size="15" />{{ draft === example.code ? '返回示例库' : '放弃试改并返回示例库' }}</button>
      <button ref="cancel" type="button" :disabled="busy" @click="back">{{ example && !confirming ? '回到原稿' : confirming ? '取消' : '关闭' }}</button>
      <template v-if="!confirming">
        <button v-if="mode === 'history'" :disabled="busy || original === history[0]?.code" @click="finish('pin')">保存当前版本</button>
        <button v-if="example || history.length" :disabled="busy || candidate === original || (example && !candidate.trim())"
          :class="{ primary: !example }" @click="confirmChange">{{ example ? '替换原稿…' : '恢复此版本…' }}</button>
        <button v-if="example || history.length" :disabled="busy || !candidate.trim()" :class="{ primary: example }" @click="finish('copy')">另存为本地文档</button>
      </template>
      <button v-else class="danger" :disabled="busy" @click="finish('replace')">{{ mode === 'clear' ? '确认清空' : example ? '确认替换' : '确认恢复' }}</button>
    </footer>
  </dialog>
</template>

<style scoped>
.source-dialog { width: min(910px, 92vw); padding: 0; font-size: 14px; }
.compact { width: min(470px, 92vw); }
header, footer, .safe, button { display: flex; align-items: center; gap: 8px; }
header, footer { padding: 16px 22px; }
h2 { margin: 0; font-size: 17px; }
header { border-bottom: var(--line); justify-content: space-between; }
main { padding: 20px 22px; line-height: 1.7; color: var(--text-secondary); overflow-wrap: anywhere; }
p, pre { margin: 0; }
p + p { margin-top: 14px; }
.safe { font-size: 13px; color: #067456; background: #edf9f4; padding: 10px; border-radius: 8px; }
.hint, .entries span { color: var(--text-muted); font-size: 13px; }
.cloud, .warning { color: #b44325; }
.warning { padding: 0 22px 16px; }
footer { flex-wrap: wrap; border-top: var(--line); justify-content: flex-end; }
button { border: var(--line-strong); font: inherit; font-size: 13px; font-weight: 600; padding: 8px 13px; color: var(--text-secondary); border-radius: 8px; background: white; cursor: pointer; }
.browse { margin-right: auto; color: var(--primary-strong); }
button:first-child, .close { border-color: transparent; }
.close { padding: 6px; }
button:hover:enabled { background: var(--surface-hover); }
.primary, .primary:hover:enabled { background: var(--primary-strong); color: white; }
.danger, .danger:hover:enabled { background: #be3148; color: white; }
button:disabled { opacity: .5; cursor: default; }
.columns { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: minmax(0, 1fr); height: min(380px, 53vh); margin-top: 14px; gap: 14px; }
.comparing { width: min(1130px, 94vw); }
.versions { grid-template-columns: 192px minmax(0, 1fr); }
.comparison {
  display: grid;
  grid-template: auto minmax(0, 1fr) / repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.comparison-note { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; }
.compare-mode { margin-left: auto; padding: 5px 10px; color: var(--primary-strong); background: #f2f3ff; }
.versions:has(.visual) { height: min(640px, calc(94dvh - 204px)); }
.comparison > .visual { grid-column: 1 / -1; }
.compare-mode + .compare-mode { margin-left: 0; }
.comparison-note span { color: var(--text-secondary); font-size: 12px; }
.comparison section { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 6px; }
.comparison h3 { margin: 0; font-size: 13px; font-weight: 600; }
.comparison pre { tab-size: 2; }
.comparison section:last-child h3 { color: var(--primary-strong); }
textarea, pre { width: 100%; height: 100%; padding: 14px; min-width: 0; min-height: 0; border: var(--line); border-radius: 10px; font: 13px/1.7 monospace; overflow: auto; resize: none; color: var(--text-primary); }
pre { white-space: pre-wrap; overflow-wrap: anywhere; background: var(--surface-soft); }
.entries { overflow: auto; padding-right: 6px; }
.entries button { display: grid; width: 100%; justify-items: start; border-color: transparent; gap: 3px; margin-bottom: 4px; }
.entries span { font-size: 12px; font-weight: 400; }
.entries [aria-pressed=true] { background: #f0f0ff; color: var(--primary-strong); }
.empty { display: grid; gap: 14px; justify-items: center; padding: 42px 0; color: var(--text-muted); }
</style>
