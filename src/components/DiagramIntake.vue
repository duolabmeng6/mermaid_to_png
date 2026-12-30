<script setup lang="ts">
import { computed, inject, ref, shallowRef, watch } from 'vue'
import { CodeXml, Eye, FilePlus2, LoaderCircle, X } from '@lucide/vue'
import { renderMermaidDiagram, type RenderedMermaidDiagram } from '../composables/useMermaidRenderer'
import { workDocumentsKey } from '../composables/useWorkDocuments'
import { aiToolsKey } from '../composables/useAiGeneration'
import { MAX_TITLE_LENGTH, type DocumentSettings } from '../utils/workDocuments'
import { isSmallEdit } from '../utils/editorInteraction'
import type { SopDraft } from '../utils/sopDraft'
import FlowCanvas from './FlowCanvas.vue'

const props = defineProps<{
  heading: string; title: string; source: string; settings?: DocumentSettings
  instruction: string; error?: string; busy?: boolean; sop?: SopDraft['rows']
}>()
const emit = defineEmits<{ close: []; created: [message: string] }>()
const docs = inject(workDocumentsKey)!
const { apply, target } = inject(aiToolsKey)!
const { version, settings, source: original } = target.value
const stale = computed(() => target.value.version !== version)
const dialog = ref<HTMLDialogElement>()
const name = ref(props.title)
const image = shallowRef<RenderedMermaidDiagram>()
const renderError = ref('')
const saveError = ref('')
const saving = ref(false)
const confirming = ref(false)
const showSource = ref(false)
const invalid = computed(() => saving.value || props.busy || !image.value || !!props.error)
watch(() => props.title, (next, previous) => { if (name.value === previous) name.value = next })
watch([() => props.source, () => props.settings], async ([code], [previous], cleanup) => {
  confirming.value = false
  renderError.value = saveError.value = ''
  image.value = undefined
  if (!code) { showSource.value = false; return }
  const controller = new AbortController()
  const { theme, layout, nodeSizing } = props.settings ?? settings
  const { signal } = controller
  cleanup(() => controller.abort())
  if (isSmallEdit(previous, code)) await new Promise(resolve => setTimeout(resolve, 100))
  if (signal.aborted) return
  try {
    const result = await renderMermaidDiagram(code, theme, layout, nodeSizing, { signal })
    if (!signal.aborted) image.value = result
  } catch {
    if (!signal.aborted) renderError.value = '图表无法预览，请检查输入或重新生成。原文档已保留。'
  }
}, { immediate: true })
async function save(copy: boolean) {
  if (invalid.value || (!copy && (stale.value || props.sop))) return
  if (!copy && original && !confirming.value) { confirming.value = true; return }
  saving.value = true
  try {
    if (copy) {
      const options = { settings: props.settings ?? settings, sop: props.sop }
      if (!await docs.createFromDiagram(props.source, name.value.trim() || props.title, options)) {
        saveError.value = docs.status.value
        return
      }
      emit('created', options.sop ? '已在本地新建文档。在「分享与交付 → SOP 文档」中恢复草稿。'
        : '已创建「' + docs.active.value?.title + '」，保存在本地')
    } else if (!await apply(props.source, version, false)) {
      saveError.value = '无法安全写入当前图，可另存为本地文档。'
      return
    }
    dialog.value?.close()
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : '无法保存，请检查原文档后重试。'
  } finally { saving.value = false }
}
</script>

<template>
  <dialog v-modal ref="dialog" :aria-label="heading" @keydown.stop @paste.capture="saving && $event.stopImmediatePropagation()"
    @drop.capture.prevent="saving && $event.stopImmediatePropagation()" @dragover.prevent @close="$emit('close')" @cancel="saving && $event.preventDefault()">
    <header><slot name="icon" /><h2>{{ heading }}</h2><span>{{ instruction }}</span>
      <button type="button" aria-label="关闭" class="close" :disabled="saving" @click="dialog?.close()"><X :size="19" /></button>
    </header>
    <div class="panes">
      <section class="input"><slot :saving="saving" :confirming="confirming" /></section>
      <section class="result">
        <div class="bar"><strong>可编辑图表</strong>
          <button v-if="source" type="button" class="toggle" @click="showSource = !showSource">
            <component :is="showSource ? Eye : CodeXml" :size="15" />{{ showSource ? '查看图形' : '查看源码' }}
          </button>
        </div>
        <pre v-if="showSource && source" tabindex="0">{{ source }}</pre>
        <FlowCanvas v-else-if="image" :image="image" />
        <div v-else class="empty" role="status">
          <template v-if="source && !renderError"><LoaderCircle :size="23" />正在预览…</template>
          <slot v-else name="empty" />
        </div>
      </section>
    </div>
    <div v-if="error || renderError || saveError" role="alert">{{ error || renderError || saveError }}</div>
    <footer v-if="confirming">
      <span>只替换当前图，可用一次撤销恢复。</span>
      <button type="button" class="button button--secondary" :disabled="saving" @click="confirming = false">返回</button>
      <button type="button" class="button button--primary" :disabled="invalid || stale" @click="save(false)">确认替换当前图</button>
    </footer>
    <footer v-else>
      <template v-if="source">
        <label>新文档名称<input v-model="name" :placeholder="title" :maxlength="MAX_TITLE_LENGTH" :disabled="saving"></label>
        <button type="button" class="button button--secondary" :disabled="invalid || stale || !!sop" :title="sop ? '本机 SOP 草稿仅随新建文档保存' : undefined" @click="save(false)">
          {{ stale ? '原稿已变化' : original ? '替换当前图…' : '插入当前文档' }}
        </button>
        <button type="button" class="button button--primary" :disabled="invalid" @click="save(true)"><FilePlus2 :size="16" />新建本地文档</button>
      </template>
      <slot v-else name="actions" />
    </footer>
  </dialog>
</template>

<style scoped>
dialog { padding: 0; width: min(1010px, 94vw); height: min(676px, 93dvh); border: var(--line); border-radius: 18px;
  box-shadow: 0 16px 64px #15234e2b; color: var(--text-primary); font-size: 13px; }
dialog[open] { display: flex; flex-direction: column; }
header, footer, .bar, label, .toggle, .close { display: flex; align-items: center; gap: 9px; }
header, footer { padding: 16px 22px; }
header { border-bottom: var(--line); color: var(--primary-strong); }
h2 { margin: 0 6px 0 0; font-size: 18px; color: var(--text-primary); }
header span, footer span, label, .empty { color: var(--text-secondary); }
.close, .toggle { margin-left: auto; padding: 6px; border: none; background: transparent; color: var(--text-secondary); border-radius: 8px; }
.close:hover, .toggle:hover { background: var(--surface-hover); color: var(--primary-strong); }
.panes { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr; padding: 18px 22px; gap: 18px; }
section { min-height: 0; min-width: 0; display: flex; flex-direction: column; }
.input { gap: 12px; overflow-y: auto; }
.result { background: #f9faff; border: var(--line); border-radius: 14px; overflow: hidden; }
.bar { height: 43px; padding: 0 14px; background: white; border-bottom: var(--line); }
pre { white-space: pre-wrap; overflow: auto; overflow-wrap: anywhere; flex: 1; margin: 0; padding: 14px; font: 13px/1.6 ui-monospace, monospace; }
.empty, .canvas { flex: 1; }
.empty { display: flex; align-items: center; justify-content: center; flex-direction: column; text-align: center; gap: 12px; padding: 26px; line-height: 1.8; }
footer { border-top: var(--line); justify-content: flex-end; }
footer span, label { margin-right: auto; }
label input { width: 258px; height: 34px; border: var(--line-strong); border-radius: 9px; padding: 6px 10px; color: var(--text-primary); }
[role="alert"] { margin: 0 22px 14px; padding: 9px 12px; color: #ad4218; background: #fff4e9; border-radius: 9px; }
</style>
