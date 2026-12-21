<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { History, ShieldCheck, X } from '@lucide/vue'
import { renderMermaidDiagram } from '../composables/useMermaidRenderer'
import type { WorkDocuments } from '../composables/useWorkDocuments'
import type { DiagramExample } from '../types/diagram'
import { createSvgBlob, resolveBackgroundColor } from '../utils/exportDiagram'
import { scanMermaid } from '../utils/extractMermaidBlocks'
import { syncPreview } from '../utils/syncPreview'
import SourcePreview from './SourcePreview.vue'
import { REVISION_LIMIT } from '../utils/workDocuments'

const props = defineProps<{
  action: DiagramExample | 'clear' | 'history'
  documents: WorkDocuments
  source: string
  count: number
}>()
const emit = defineEmits<{ close: []; done: [message: string] }>()
const dialog = ref<HTMLDialogElement>()
const cancel = ref<HTMLButtonElement>()
const doc = props.documents.active.value!
const original = props.source
const mode = props.action
const example = typeof mode === 'object' ? mode : undefined
const history = doc.revisions ?? []
const selected = ref(0)
const draft = ref(example?.code ?? '')
const candidate = computed(() => mode === 'clear' ? '' : example ? draft.value : history[selected.value]?.code ?? '')
const comparison = computed(() => [
  { label: '当前源码', preview: syncPreview(original, candidate.value, 'full') },
  { label: '历史源码', preview: syncPreview(candidate.value, original, 'full') },
])
const confirming = ref(mode === 'clear')
const busy = ref(false)
const warning = ref('')
const images = ref<string[]>([])
const error = ref('')
const title = computed(() => mode === 'clear' ? '清空文档内容' : confirming.value ?
  (example ? '替换整份文档' : '恢复此版本') : example ? '试用' + example.name + '示例' : '版本历史')
const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium', hour12: false })
onMounted(() => dialog.value?.showModal())
watch(draft, (code, _, cleanup) => {
  if (!example) return
  images.value = []
  error.value = ''
  if (!code.trim()) return
  const controller = new AbortController()
  const { signal } = controller
  const urls: string[] = []
  const timer = window.setTimeout(async () => {
    try {
      const { theme, layout, nodeSizing, background } = doc.settings
      const { blocks, open } = scanMermaid(code)
      if (open) throw new Error('第 ' + open.line + ' 行的 Mermaid 代码块尚未闭合')
      if (!blocks.length) throw new Error('请添加 Mermaid 代码块')
      for (const block of blocks) {
        const result = await renderMermaidDiagram(block.code, theme, layout, nodeSizing, { signal })
        if (signal.aborted) return
        urls.push(URL.createObjectURL(createSvgBlob(result.svg, resolveBackgroundColor(background, theme))))
      }
      images.value = urls
    } catch (e) {
      if (!signal.aborted) error.value = (e as Error).message || '暂时无法预览'
    }
  }, 120)
  cleanup(() => {
    window.clearTimeout(timer)
    controller.abort()
    urls.forEach(url => URL.revokeObjectURL(url))
  })
}, { immediate: true })

async function finish(kind: 'copy' | 'pin' | 'replace') {
  if (busy.value) return
  busy.value = true
  try {
    const reason = kind === 'pin' ? '手动保存' : example ? '替换示例前' : mode === 'clear' ? '清空前' : '恢复版本前'
    const ok = kind === 'copy'
      ? await props.documents.createFromDiagram(candidate.value, example ? example.name + '示例' : doc.title + ' 历史副本')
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
        <div class="canvas" :class="{ multiple: images.length > 1 }">
          <template v-if="images.length">
            <img v-for="(url, i) in images" :key="url" :src="url" :alt="images.length > 1 ? '示例预览 ' + (i+1) : '示例预览'">
          </template>
          <pre v-else-if="error">{{ error }}</pre>
          <span v-else>{{ draft.trim() ? '正在绘图…' : '输入示例源码' }}</span>
        </div>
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
            <template v-if="comparison[0].preview.line">
              <strong>首处差异在第 {{ comparison[0].preview.line }} 行</strong>
              <span>恢复时会用右侧版本替换当前源码</span>
            </template>
            <span v-else>与当前源码相同</span>
          </div>
          <section v-for="side in comparison" :key="side.label">
            <h3>{{ side.label }}</h3>
            <SourcePreview :preview="side.preview" :aria-label="side.label" />
          </section>
        </div>
      </div>
      <div v-else class="empty"><History :size="32"/>还没有保存的版本。清空或替换前会自动保留一份。</div>
    </main>
    <p v-if="warning" class="warning" role="alert">{{ warning }}</p>
    <footer>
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
header { border-bottom: 1px solid var(--border); justify-content: space-between; }
main { padding: 20px 22px; line-height: 1.7; color: var(--text-secondary); overflow-wrap: anywhere; }
p, pre { margin: 0; }
p + p { margin-top: 14px; }
.safe { font-size: 13px; color: #067456; background: #edf9f4; padding: 10px; border-radius: 8px; }
.hint, .entries span { color: var(--text-muted); font-size: 13px; }
.cloud, .warning, .canvas pre { color: #b44325; }
.warning { padding: 0 22px 16px; }
footer { flex-wrap: wrap; border-top: 1px solid var(--border); justify-content: flex-end; }
button { border: 1px solid var(--border-strong); font: inherit; font-size: 13px; font-weight: 600; padding: 8px 13px; color: var(--text-secondary); border-radius: 8px; background: white; cursor: pointer; }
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
.comparison-note span { color: var(--text-secondary); font-size: 12px; }
.comparison section { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 6px; }
.comparison h3 { margin: 0; font-size: 13px; font-weight: 600; }
.comparison pre { tab-size: 2; }
.comparison section:last-child h3 { color: var(--primary-strong); }
textarea, .canvas, pre { width: 100%; height: 100%; padding: 14px; min-width: 0; min-height: 0; border: 1px solid var(--border); border-radius: 10px; font: 13px/1.7 monospace; overflow: auto; resize: none; color: var(--text-primary); }
.canvas { display: grid; grid-template: minmax(0,1fr) / minmax(0,1fr); place-items: center; }
.canvas.multiple { grid-template-rows: none; grid-auto-rows: minmax(170px, 1fr); gap: 12px; }
.canvas pre { border: none; }
.canvas img { width: 100%; height: 100%; object-fit: contain; min-height: 0; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; background: var(--surface-soft); }
.entries { overflow: auto; padding-right: 6px; }
.entries button { display: grid; width: 100%; justify-items: start; border-color: transparent; gap: 3px; margin-bottom: 4px; }
.entries span { font-size: 12px; font-weight: 400; }
.entries [aria-pressed=true] { background: #f0f0ff; color: var(--primary-strong); }
.empty { display: grid; gap: 14px; justify-items: center; padding: 42px 0; color: var(--text-muted); }
</style>
