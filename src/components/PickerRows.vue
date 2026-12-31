<script setup lang="ts">
import { pickerTime } from '../utils/documentTime'
import { computed, onMounted, watch } from 'vue'
import {
  Box, ChartGantt, Check, Cloud, File, Files, FileText, LoaderCircle, MessagesSquare, Network, Workflow,
} from '@lucide/vue'
import { useListWindow } from '../composables/useListWindow'
import type { DavSync } from '../composables/useDavSync'
import { extractMermaidBlocks } from '../utils/extractMermaidBlocks'
import { diagramHeader } from '../utils/mermaidSourceLines'
import { isLibraryName, type DavEntry } from '../utils/davEndpoint'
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
const height = 54
const { list, start, rows, padding, reset, reveal, capacity } = useListWindow(() => props.items, height)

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
  const state = props.sync.stateOf(doc)
  const status = state.kind === 'local' ? '仅本地' : state.title
  return {
    ...shape, key: doc.id, title: doc.title, active: props.sync.active.value?.id === doc.id,
    detail: [shape.type, status, pickerTime(doc.updatedAt)].join(' · '),
    action: '', pending: false, disabled: false,
  }
}

function remoteInfo(item: DavEntry) {
  const archive = isLibraryName(item.name)
  const linked = props.sync.byName(item.name)
  const current = linked && linked.id === props.sync.active.value?.id
  const action = archive ? '预览导入' : current ? '当前文档' : linked ? '继续编辑' : '打开编辑'
  const alias = props.sync.titles.alias(item)
  const type = archive ? '整库备份' : linked ? props.sync.stateOf(linked).title : '仅远端'
  return {
    key: item.name, title: props.sync.titles.title(item), active: false,
    detail: [type, alias ? '远端文件名 ' + alias : item.modified === null ? '' : pickerTime(item.modified)].filter(Boolean).join(' · '),
    icon: archive ? Files : Cloud, tone: archive ? 'amber' : 'blue', action,
    pending: props.pending === item.name, disabled: !props.sync.canRequest.value && !linked,
  }
}

const visible = computed(() => rows.value.map((item, i) => ({
  index: start.value + i, ...('name' in item ? remoteInfo(item) : localInfo(item)),
})))

// The combobox keeps focus during wheel and scrollbar scrolling. Keep its
// active option fully visible even if the previous row has been recycled.
function alignCursor() {
  const el = list.value
  const { cursor, items } = props
  if (!el?.clientHeight || cursor < 0 || cursor >= items.length) return false
  const first = Math.min(items.length - 1, Math.ceil(el.scrollTop / height))
  const last = Math.floor((el.scrollTop + el.clientHeight) / height) - 1
  const next = Math.max(first, Math.min(cursor, last))
  if (next === cursor) return true
  emit('highlight', next)
  return false
}
const showCurrent = () => reveal(props.cursor)
watch(() => props.items, reset)
watch([() => props.items, () => props.cursor, capacity], showCurrent, { flush: 'post' })
onMounted(showCurrent)
defineExpose({ reveal: showCurrent, alignCursor, pageSize: () => Math.max(1, Math.floor((list.value?.clientHeight ?? 0) / height)) })
</script>

<template>
  <div ref="list" class="rows" role="group" :aria-label="label" @mousedown.prevent @scroll.passive="alignCursor">
    <ul role="presentation" :style="padding">
      <li v-for="row in visible" :id="prefix + row.index" :key="row.key" role="option"
        :aria-label="row.title" :aria-description="[row.detail, row.action].filter(Boolean).join(' · ')"
        :aria-posinset="row.index + 1" :aria-setsize="items.length" :aria-selected="row.active"
        :aria-disabled="row.disabled" :class="{ highlighted: cursor === row.index }"
        @pointermove="emit('highlight', row.index)" @click="!row.disabled && emit('choose', row.index)">
        <span class="kind" :class="row.tone"><component :is="row.icon" :size="17" aria-hidden="true" /></span>
        <span class="summary">
          <strong :title="row.title">{{ row.title }}</strong>
          <small :title="row.detail">{{ row.detail }}</small>
        </span>
        <LoaderCircle v-if="row.pending" class="spinning" :size="16" />
        <Check v-else-if="row.active" :size="17" :stroke-width="2.5" aria-hidden="true" />
        <span v-else-if="row.action" class="action">{{ row.action }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.rows { overflow-anchor: none; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
ul { height: var(--list-height); margin: 0; padding: var(--before) 0 0; list-style: none; overflow: clip; }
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
