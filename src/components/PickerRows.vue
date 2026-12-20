<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Box, ChartGantt, Check, Cloud, File, Files, FileText, LoaderCircle, MessagesSquare, Network, Workflow,
} from '@lucide/vue'
import type { DavSync } from '../composables/useDavSync'
import { extractMermaidBlocks } from '../utils/extractMermaidBlocks'
import { diagramHeader } from '../utils/mermaidSourceLines'
import { displayName, isLibraryName, type DavEntry } from '../utils/webDav'
import type { WorkDocument } from '../utils/workDocuments'

const props = defineProps<{
  items: (DavEntry | WorkDocument)[]
  label: string
  prefix: string
  cursor: number
  sync: DavSync
  pending?: string
}>()
const emit = defineEmits<{ highlight: [index: number]; choose: [index: number] }>()
const list = ref<HTMLElement>()
const offset = ref(0)
const height = 54
const windowStart = computed(() => props.items.length > 100 ? Math.max(0, offset.value - 6) : 0)
const windowEnd = computed(() => props.items.length > 100 ? Math.min(props.items.length, offset.value + 14) : props.items.length)
const modified = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
})

// Inspect only a short prefix when opening the picker, even for multi-MiB documents.
function describe(code: string) {
  if (!code) return { icon: File, type: '空白文档', tone: 'slate' }
  const blocks = extractMermaidBlocks(code.slice(0, 2048))
  if (blocks.length > 1) return { icon: Files, type: '多图文档', tone: 'blue' }
  const header = diagramHeader(blocks[0]?.code ?? '')?.text ?? ''
  if (/^(flowchart|graph)\b/.test(header)) return { icon: Workflow, type: '流程图', tone: 'indigo' }
  if (/^mindmap\b/.test(header)) return { icon: Network, type: '脑图', tone: 'teal' }
  if (/^sequenceDiagram\b/.test(header)) return { icon: MessagesSquare, type: '时序图', tone: 'blue' }
  if (/^classDiagram\b/.test(header)) return { icon: Box, type: '类图', tone: 'amber' }
  if (/^gantt\b/.test(header)) return { icon: ChartGantt, type: '甘特图', tone: 'teal' }
  return { icon: FileText, type: '文档', tone: 'slate' }
}

function localInfo(doc: WorkDocument) {
  const shape = describe(doc.code)
  const status = doc.sync ? props.sync.stateOf(doc).title : '仅本地'
  return {
    ...shape, key: doc.id, title: doc.title, active: props.sync.active.value?.id === doc.id,
    detail: [shape.type, status, modified.format(new Date(doc.updatedAt))].join(' · '),
    action: '', pending: false, disabled: false,
  }
}

function remoteInfo(item: DavEntry) {
  const archive = isLibraryName(item.name)
  const linked = props.sync.byName(item.name)
  const current = linked && linked.id === props.sync.active.value?.id
  const offline = !props.sync.online.value
  const action = archive ? '预览导入' : current ? '当前文档' : linked ? '继续编辑' : '打开编辑'
  const type = archive ? '整库备份' : linked ? props.sync.stateOf(linked).title : '仅远端'
  return {
    key: item.name, title: displayName(item), active: false,
    detail: [type, item.modified === null ? '' : modified.format(new Date(item.modified))].filter(Boolean).join(' · '),
    icon: archive ? Files : Cloud, tone: archive ? 'amber' : 'blue', action,
    pending: props.pending === item.name, disabled: offline && !linked,
  }
}

const visible = computed(() => props.items.slice(windowStart.value, windowEnd.value).map((item, i) => ({
  index: windowStart.value + i, ...('name' in item ? remoteInfo(item) : localInfo(item)),
})))

function reveal() {
  const el = list.value
  if (!el || props.cursor < 0 || props.cursor >= props.items.length) return
  const top = props.cursor * height
  if (top < el.scrollTop) el.scrollTop = top
  else if (top + height > el.scrollTop + el.clientHeight) el.scrollTop = top + height - el.clientHeight
  offset.value = Math.floor(el.scrollTop / height)
}
watch(() => props.items, () => {
  if (list.value) list.value.scrollTop = 0
  offset.value = 0
})
watch([() => props.items, () => props.cursor], reveal, { flush: 'post' })
const observer = new ResizeObserver(reveal)
onMounted(() => { observer.observe(list.value!); reveal() })
onBeforeUnmount(() => observer.disconnect())
defineExpose({ reveal })
</script>

<template>
  <ul ref="list" role="group" :aria-label="label" :style="{ '--row-height': height + 'px' }"
    @scroll="offset = Math.floor(list!.scrollTop / height)" @mousedown.prevent>
    <li v-if="windowStart" role="presentation" :style="{ height: windowStart * height + 'px' }"></li>
    <li v-for="row in visible" :id="prefix + row.index" :key="row.key" role="option"
      :aria-label="row.title" :aria-description="[row.detail, row.action].filter(Boolean).join(' · ')"
      :aria-posinset="row.index + 1" :aria-setsize="items.length" :aria-selected="row.active"
      :aria-disabled="row.disabled" :class="{ highlighted: cursor === row.index }"
      @pointermove="emit('highlight', row.index)" @click="!row.disabled && emit('choose', row.index)">
      <span class="kind" :class="row.tone"><component :is="row.icon" :size="17" aria-hidden="true" /></span>
      <span class="summary">
        <strong :title="row.title">{{ row.title }}</strong>
        <small>{{ row.detail }}</small>
      </span>
      <LoaderCircle v-if="row.pending" class="spinning" :size="16" />
      <Check v-else-if="row.active" :size="17" :stroke-width="2.5" aria-hidden="true" />
      <span v-else-if="row.action" class="action">{{ row.action }}</span>
    </li>
    <li v-if="windowEnd < items.length" role="presentation" :style="{ height: (items.length - windowEnd) * height + 'px' }"></li>
  </ul>
</template>

<style scoped>
ul { margin: 0; padding: 0; list-style: none; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
[role=option] { display: flex; align-items: center; gap: 11px; height: var(--row-height); padding: 0 11px 0 9px; border-radius: 9px; cursor: pointer; }
[role=option].highlighted { background: var(--surface-hover); }
[role=option][aria-selected=true] { color: var(--primary-strong); }
[role=option][aria-selected=true].highlighted { background: #eff0ff; }
[role=option][aria-disabled=true] { cursor: default; opacity: .65; }
small { font-size: 11.5px; color: var(--text-muted); white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.action { color: var(--primary-strong); font-size: 12px; font-weight: 550; }
.kind { flex: none; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px; }
.indigo { color: #5551ce; background: #e7e8ff; }
.teal { color: #097968; background: #ddf6ee; }
.blue { color: #126eb2; background: #e3f1ff; }
.amber { color: #a85811; background: #fff0d7; }
.slate { color: #62728c; background: #ecf0f6; }
.summary { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; }
strong { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 13.5px; font-weight: 600; }
@media (prefers-reduced-motion: no-preference) {
  .spinning { animation: spin 1.2s linear infinite; }
}
@keyframes spin { to { transform: rotate(360deg); } }
</style>
