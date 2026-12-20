<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Check, Code2, Copy, Expand, Image, LoaderCircle, X } from '@lucide/vue'
import { restoreAnnotations } from '../utils/aiPrivacy'
import { renderMermaidDiagram } from '../composables/useMermaidRenderer'
import { createSvgBlob, resolveBackgroundColor } from '../utils/exportDiagram'
import { checkGeneratedSource, type ApplyDiagram, type AssistantTarget } from '../utils/aiDiagram'

const props = defineProps<{
  source: string
  version: number
  target: AssistantTarget
  replace: boolean
  fromScratch: boolean
  apply: ApplyDiagram
  busy: boolean
  latest: boolean
  older: boolean
}>()
const emit = defineEmits<{ repair: []; rendered: [valid: boolean] }>()
const image = ref('')
const error = ref('')
const notice = ref('')
const copied = ref(false)
const showCode = ref(false)
const saving = ref(false)
const large = ref<HTMLDialogElement>()
const restored = computed(() => {
  if (props.fromScratch || !props.replace) return { source: props.source, total: 0, kept: 0 }
  try { return restoreAnnotations(props.target.source, props.source) }
  catch { return null }
})
const applied = computed(() => props.target.source === props.source || restored.value?.source === props.target.source)
const stale = computed(() => !applied.value && props.target.version !== props.version)
const preferNew = computed(() => stale.value || (!applied.value && props.replace && props.fromScratch))
let copiedTimer: number | undefined

watch([() => props.source, () => props.target.settings.theme, () => props.target.settings.layout,
  () => props.target.settings.nodeSizing, () => props.target.settings.background], async ([source, theme, layout, sizing, background], _, cleanup) => {
  const controller = new AbortController()
  const { signal } = controller
  let url = ''
  cleanup(() => {
    controller.abort()
    if (url) URL.revokeObjectURL(url)
  })
  image.value = error.value = ''
  try {
    checkGeneratedSource(source)
    const result = await renderMermaidDiagram(source, theme, layout, sizing, { priority: 'thumbnail', signal })
    if (signal.aborted) return
    url = URL.createObjectURL(createSvgBlob(result.svg, resolveBackgroundColor(background, theme)))
    image.value = url
  } catch (e) {
    if (!signal.aborted) {
      error.value = (e instanceof Error && e.message.split('\n')[0].slice(0, 140)) || 'Mermaid 语法无效。'
      showCode.value = true
    }
  } finally { if (!signal.aborted) emit('rendered', !!image.value) }
}, { immediate: true })

async function copy() {
  try {
    await navigator.clipboard.writeText(props.source)
    notice.value = ''
    copied.value = true
    window.clearTimeout(copiedTimer)
    copiedTimer = window.setTimeout(() => { copied.value = false }, 1800)
  } catch {
    showCode.value = true
    notice.value = '浏览器未允许复制，请选中源码手动复制。'
  }
}
onBeforeUnmount(() => window.clearTimeout(copiedTimer))

async function apply(newDocument: boolean) {
  if (saving.value || !image.value || props.busy || (!newDocument && stale.value)) return
  notice.value = ''
  saving.value = true
  try {
    const source = newDocument ? props.source : restored.value?.source
    if (!source || !await props.apply(source, props.version, newDocument)) {
      notice.value = newDocument ? '未能保存新文档，请检查文档容量和保存状态。' : '原稿未修改，请检查文档状态。'
    }
  } catch { notice.value = '应用失败，请复制源码留存。' }
  finally { saving.value = false }
}
</script>

<template>
  <section class="proposal" aria-label="AI 图表方案">
    <header>
      <button type="button" :aria-pressed="!showCode" :disabled="!!error" @click="showCode = false"><Image :size="14" />预览</button>
      <button type="button" :aria-pressed="showCode" @click="showCode = true"><Code2 :size="14" />源码</button>
      <button type="button" class="copy" title="复制源码" :aria-label="copied ? '已复制' : '复制源码'" @click="copy">
        <Check v-if="copied" :size="14" /><Copy v-else :size="14" />{{ copied ? '已复制' : '复制' }}
      </button>
      <button v-if="image" type="button" title="放大查看" aria-label="放大图表" @click="large?.showModal()"><Expand :size="14" /></button>
    </header>
    <pre v-if="showCode" tabindex="0">{{ source }}</pre>
    <button v-else-if="image" type="button" class="image" aria-label="查看大图" @click="large?.showModal()">
      <img :src="image" alt="AI 生成的图表" />
    </button>
    <div v-else class="loading"><LoaderCircle class="spinning" :size="16" />正在生成预览…</div>
    <div v-if="error" class="problem">
      <p role="alert">暂时无法预览 · {{ error }}</p>
      <button v-if="latest" type="button" :disabled="busy" @click="emit('repair')">让助手修正</button>
    </div>
    <template v-else-if="image">
      <p v-if="stale && !older" class="warning">原稿已变化。可另存为新文档或重新生成。</p>
      <p v-if="!restored" class="warning">无法安全读取原图资料，请展开折叠分支后再试。</p>
      <p v-else-if="restored.total && !stale && !applied" class="warning">替换时保留 {{ restored.kept }} / {{ restored.total }} 个节点的本地资料。{{ restored.kept < restored.total ? '有节点未匹配，建议另存为新文档。' : '' }}</p>
      <div class="actions">
        <span v-if="stale && older" class="history">历史版本</span>
        <button v-if="!preferNew" type="button" :disabled="busy || saving" @click="apply(true)">另存为新文档</button>
        <span v-if="applied"><Check :size="14" />已应用</span>
        <button v-else-if="!stale && restored" type="button" :class="{primary: !preferNew}" :disabled="busy || saving" @click="apply(false)">
          {{ replace ? '替换当前图' : '插入图表' }}
        </button>
        <button v-if="preferNew" type="button" class="primary" :disabled="busy || saving" @click="apply(true)">另存为新文档</button>
      </div>
    </template>
    <p v-if="notice" class="warning" role="status">{{ notice }}</p>
    <dialog v-if="image" ref="large" aria-label="AI 图表预览">
      <header><strong>图表预览</strong><button type="button" aria-label="关闭大图" @click="large?.close()"><X :size="18" /></button></header>
      <img :src="image" alt="放大的 AI 图表" />
    </dialog>
  </section>
</template>

<style scoped>
.proposal { margin-top: 9px; border: 1px solid var(--border-strong); border-radius: 12px; overflow: hidden; background: white; }
header, .actions, button, .loading, .actions span { display: flex; align-items: center; gap: 5px; }
header { padding: 6px 8px; background: var(--surface-soft); border-bottom: 1px solid var(--border); }
button, .actions span { font-size: 12px; font-weight: 550; }
button { justify-content: center; padding: 5px 7px; border: 1px solid transparent; background: transparent; color: var(--text-secondary); border-radius: 7px; cursor: pointer; }
button:hover:enabled { color: var(--primary-strong); background: #eef0ff; }
button:disabled { cursor: default; opacity: .6; }
button[aria-pressed=true] { color: var(--primary-strong); background: white; box-shadow: 0 1px 4px #18204016; }
.copy { margin-left: auto; }
button.image { display: block; width: 100%; height: 186px; padding: 9px 12px; cursor: zoom-in; border-radius: 0; }
button.image:hover:enabled { background: #fafbff; }
img { width: 100%; height: 100%; object-fit: contain; }
pre { margin: 0; padding: 12px; max-height: 186px; overflow: auto; white-space: pre; color: #303954; font: 12px/1.6 Consolas, monospace; overscroll-behavior: contain; }
.actions { justify-content: flex-end; padding: 9px; gap: 8px; border-top: 1px solid var(--border); }
.actions button { min-height: 31px; border-color: var(--border); padding-inline: 10px; }
.actions span { padding-inline: 9px; color: #067151; }
.actions .history { margin-right: auto; color: var(--text-muted); }
button.primary { border-color: transparent; background: var(--primary-strong); color: white; }
button.primary:hover:enabled { background: #403dca; color: white; }
.loading, .problem, .warning { padding: 10px 12px; font-size: 12px; color: var(--text-muted); }
.warning, .problem { color: #984627; background: #fff7ee; overflow-wrap: anywhere; }
p { margin: 0; line-height: 1.6; }
.problem button { padding: 6px 0 0; color: var(--primary-strong); }
dialog { padding: 0; width: min(1100px, 92vw); height: min(840px, 90dvh); overflow: hidden; }
dialog header { height: 48px; justify-content: space-between; padding: 0 15px; font-size: 14px; }
dialog img { height: calc(100% - 48px); padding: 20px; }
</style>
