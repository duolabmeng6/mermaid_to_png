<script setup lang="ts">
import { computed, inject, ref, toRef, watch } from 'vue'
import { CodeXml, Eye, FilePlus2, LoaderCircle, X } from '@lucide/vue'
import { useMermaidRenderer } from '../composables/useMermaidRenderer'
import { workDocumentsKey } from '../composables/useWorkDocuments'
import { aiToolsKey } from '../composables/useAiGeneration'
import { MAX_TITLE_LENGTH, type DocumentSettings } from '../utils/workDocuments'
import type { SopDraft } from '../utils/sopDraft'
import FlowCanvas from './FlowCanvas.vue'

const props = defineProps<{
  heading: string; title: string; source: string; session?: number; settings?: DocumentSettings
  instruction: string; error?: string; busy?: boolean; sop?: SopDraft['rows']
}>()
const emit = defineEmits<{ close: []; created: [message: string] }>()
const docs = inject(workDocumentsKey)!
const { apply, target } = inject(aiToolsKey)!
const { version, settings, source: original } = target.value
const stale = computed(() => target.value.version !== version)
const dialog = ref<HTMLDialogElement>()
const name = ref(props.title)
const config = computed(() => props.settings ?? settings)
// Keep the view for edits to one table. Switching sheets or replacing an
// entire screenshot starts a new preview, just like switching documents.
const scope = computed(() => String(props.session ?? props.source))
const { preview: image, errorMessage, isRendering, markInput } = useMermaidRenderer(
  toRef(props, 'source'), computed(() => config.value.theme),
  computed(() => config.value.layout), computed(() => config.value.nodeSizing), scope,
)
const renderError = computed(() => errorMessage.value && '图表无法预览，请检查输入或重新生成。原文档已保留。')
const saveError = ref('')
const saving = ref(false)
const confirming = ref(false)
const showSource = ref(false)
const invalid = computed(() => saving.value || props.busy || isRendering.value || !image.value || !!(renderError.value || props.error))
watch(() => props.session, () => { name.value = props.title; showSource.value = false })
watch(() => props.title, (next, previous) => { if (name.value === previous) name.value = next })
watch([() => props.source, config], ([code]) => {
  markInput()
  confirming.value = false
  saveError.value = ''
  if (!code) showSource.value = false
})
async function save(copy: boolean) {
  if (invalid.value || (!copy && (stale.value || props.sop))) return
  if (!copy && original && !confirming.value) { confirming.value = true; return }
  saving.value = true
  try {
    if (copy) {
      const options = { settings: config.value, sop: props.sop }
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
  <dialog v-modal class="tool-dialog" ref="dialog" :aria-label="heading" @keydown.stop @paste.capture="saving && $event.stopImmediatePropagation()"
    @drop.capture.prevent="saving && $event.stopImmediatePropagation()" @dragover.prevent @close="$emit('close')" @cancel="saving && $event.preventDefault()">
    <header><slot name="icon" /><h2>{{ heading }}</h2><span>{{ instruction }}</span>
      <button type="button" aria-label="关闭" class="dialog-close push-end" :disabled="saving" @click="dialog?.close()"><X :size="19" /></button>
    </header>
    <div class="panes">
      <section class="input"><slot :saving="saving" :confirming="confirming" /></section>
      <section class="result" :aria-busy="isRendering">
        <div class="bar"><strong>可编辑图表</strong>
          <button v-if="source" type="button" class="toggle" @click="showSource = !showSource">
            <component :is="showSource ? Eye : CodeXml" :size="15" />{{ showSource ? '查看图形' : '查看源码' }}
          </button>
        </div>
        <pre v-if="showSource && source" tabindex="0">{{ source }}</pre>
        <FlowCanvas v-else-if="image && !renderError" :key="scope" :image="image" />
        <div v-else class="empty" role="status">
          <template v-if="source && !renderError"><LoaderCircle :size="23" />正在预览…</template>
          <slot v-else name="empty" />
        </div>
      </section>
    </div>
    <div v-if="error || renderError || saveError" role="alert">{{ error || renderError || saveError }}</div>
    <footer v-if="confirming">
      <span>只替换当前图，可用一次撤销恢复。</span>
      <button type="button" data-step-focus class="button button--secondary" :disabled="saving" @click="confirming = false">返回</button>
      <button type="button" class="button button--primary" :disabled="invalid || stale" @click="save(false)">确认替换当前图</button>
    </footer>
    <footer v-else>
      <template v-if="source">
        <label>新文档名称<input v-model="name" data-step-focus :placeholder="title" :maxlength="MAX_TITLE_LENGTH" :disabled="saving"></label>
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
dialog { width: min(1010px, 94vw); height: min(676px, 93dvh); font-size: 13px; }
dialog[open] { display: flex; flex-direction: column; }
.bar, label, .toggle { display: flex; align-items: center; gap: 9px; }
header span, footer span, label, .empty { color: var(--text-secondary); }
.toggle { margin-left: auto; padding: 6px; border: none; background: transparent; color: var(--text-secondary); border-radius: 8px; }
.toggle:hover { background: var(--surface-hover); color: var(--primary-strong); }
.panes { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr; padding: 18px 22px; gap: 18px; }
section { min-height: 0; min-width: 0; display: flex; flex-direction: column; }
.input { gap: 12px; overflow-y: auto; }
.result { background: #f9faff; border: var(--line); border-radius: 14px; overflow: hidden; }
.bar { height: 43px; padding: 0 14px; background: white; border-bottom: var(--line); }
pre { white-space: pre-wrap; overflow: auto; overflow-wrap: anywhere; flex: 1; margin: 0; padding: 14px; font: 13px/1.6 ui-monospace, monospace; }
.empty, .canvas { flex: 1; }
.empty { display: flex; align-items: center; justify-content: center; flex-direction: column; text-align: center; gap: 12px; padding: 26px; line-height: 1.8; }
footer span, label { margin-right: auto; }
label input { width: 258px; height: 34px; border: var(--line-strong); border-radius: 9px; padding: 6px 10px; color: var(--text-primary); }
[role="alert"] { margin: 0 22px 14px; padding: 9px 12px; color: #ad4218; background: #fff4e9; border-radius: 9px; }
</style>
