<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue'
import { ArrowRight, CornerLeftUp, Search, Waypoints, X } from '@lucide/vue'
import { isComposingKey } from '../utils/editorInteraction'
import { suggestedReview } from '../utils/flowReview'
import { flowchartStructure } from '../utils/editFlowchartNode'

const props = defineProps<{
  source: string
  from: string
  caption: string
  nodes: readonly { id: string; label: string }[]
}>()
const emit = defineEmits<{ choose: [id: string, asReturn?: boolean]; cancel: [] }>()
const listId = useId()
const field = ref<HTMLInputElement>()
const results = ref<HTMLElement>()
const query = ref('')
const open = ref(false)
const index = ref(0)
const graph = computed(() => flowchartStructure(props.source))
const suggestion = computed(() => {
  const id = suggestedReview(graph.value, props.from)
  return id && props.nodes.find(n => n.id === id)
})
const choices = computed(() => {
  const { edges } = graph.value
  const exclude = new Set([props.from])
  const previous = new Map<string, string>()
  for (const { from, to } of edges) {
    if (from === props.from) exclude.add(to)
    if (!previous.has(to)) previous.set(to, from)
  }
  const names = new Map(props.nodes.map(n => [n.id, n.label || n.id]))
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const name of names.values()) {
    if (seen.has(name)) repeated.add(name)
    seen.add(name)
  }
  return props.nodes.filter(n => !exclude.has(n.id)).map(({ id }) => {
    const name = names.get(id)!
    const parent = names.get(previous.get(id) ?? '')
    const hint = repeated.has(name) ? [parent && '上一步 ' + parent, id].filter(Boolean).join(' · ') : ''
    return { id, name, hint, search: (name + ' ' + id).toLocaleLowerCase() }
  })
})
const matches = computed(() => {
  const value = query.value.trim().toLocaleLowerCase()
  return value ? choices.value.filter(item => item.search.includes(value)) : choices.value
})
const emptyMessage = computed(() => {
  const needle = query.value.trim().toLocaleLowerCase()
  if (!needle) return '没有可选终点，请先添加其他节点'
  const found = props.nodes.find(n => n.label.toLocaleLowerCase() === needle || n.id.toLocaleLowerCase() === needle)
  if (!found) return '找不到可连接的节点，试试其他名称'
  return found.id === props.from ? '这是起点，请选择其他节点' : '已经连接到这个节点了'
})
watch(query, () => {
  index.value = 0
  open.value = true
  if (results.value) results.value.scrollTop = 0
})
onMounted(() => field.value?.focus({ preventScroll: true }))
function keydown(event: KeyboardEvent) {
  if (isComposingKey(event)) return
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('cancel')
    return
  }
  if (event.target !== field.value) return
  if (event.key === 'Enter') {
    event.preventDefault()
    const item = matches.value[index.value]
    if (open.value && item) emit('choose', item.id)
    else open.value = true
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  event.preventDefault()
  const last = Math.min(matches.value.length, 50) - 1
  if (last < 0) return
  index.value = open.value ? Math.max(0, Math.min(last, index.value + (event.key === 'ArrowDown' ? 1 : -1))) : 0
  open.value = true
  nextTick(() => results.value?.children[index.value]?.scrollIntoView({ block: 'nearest' }))
}
</script>

<template>
  <div class="link-targets" role="group" aria-label="选择连线终点" @keydown.stop="keydown">
    <Waypoints :size="17" aria-hidden="true" />
    <strong :title="caption">{{ caption }}</strong>
    <ArrowRight :size="16" aria-hidden="true" />
    <div class="target-field">
      <Search :size="15" aria-hidden="true" />
      <input ref="field" v-model="query" type="text" role="combobox" aria-label="查找连接目标"
        autocomplete="off" placeholder="输入目标节点名称" :aria-expanded="open" :aria-controls="listId"
        :aria-activedescendant="open && matches[index] ? listId + '-' + index : undefined"
        @click="open = true" @blur="open = false" />
      <div v-show="open" :id="listId" ref="results" class="results" role="listbox" aria-label="可连接的节点"
        @mousedown.prevent>
        <div v-for="(item, i) of matches.slice(0, 50)" :id="listId + '-' + i" :key="item.id"
          role="option" :aria-selected="i === index" @pointermove="index = i" @click="emit('choose', item.id)">
          <span>{{ item.name }}</span><small v-if="item.hint">{{ item.hint }}</small>
        </div>
        <p v-if="!matches.length" role="status">{{ emptyMessage }}</p>
        <p v-else-if="matches.length > 50" role="status">仅展示前 50 项，请输入更多文字筛选</p>
      </div>
    </div>
    <button v-if="suggestion" type="button" class="back-link"
      :title="'用虚线连回「' + suggestion.label + '」'" @click="emit('choose', suggestion.id, true)">
      <CornerLeftUp :size="15" /><span>虚线连回「{{ suggestion.label }}」</span>
    </button>
    <span class="instruction">点击要连接的节点 · Esc 取消</span>
    <button type="button" aria-label="取消连接" title="取消连接 (Esc)" @click="emit('cancel')"><X :size="16" />取消</button>
  </div>
</template>

<style scoped>
.link-targets {
  position: absolute; inset: 0; z-index: 12; display: flex; align-items: center; gap: 10px;
  padding: 4px 12px; font-size: 13px; color: #4338ca; background: #f2f4ff; container-type: inline-size;
}
strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; max-width: 25%; }
.link-targets > svg, button { flex: none; }
.target-field {
  display: flex; align-items: center; gap: 6px; position: relative; background: white; border-radius: 8px;
  border: 1px solid #bdc6f2; padding: 0 9px; min-width: 0; flex: 1; max-width: 320px;
}
.target-field:focus-within { border-color: #6366f1; box-shadow: 0 0 0 3px #6366f11a; }
input:focus-visible { outline: none; }
input { color: var(--text-primary); border: none; outline: none; padding: 6px 0; width: 100%; min-width: 0; font: inherit; }
.instruction { color: #586481; font-size: 12px; }
button { margin-left: auto; display: flex; align-items: center; gap: 4px; border: none; border-radius: 7px; padding: 7px; color: inherit; background: none; cursor: pointer; }
.back-link { margin-left: 0; max-width: 33%; color: #6d28d9; background: #ede9fe; font-weight: 600; }
.back-link span { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
@container (width < 850px) { .back-link + .instruction { display: none; } }
button:hover { background: #e2e7ff; }
.results {
  position: absolute; inset: calc(100% + 6px) -1px auto; min-width: min(220px, 48cqw); max-height: min(40vh, 280px);
  overflow: auto; overscroll-behavior: contain; border: 1px solid #dde3ef; border-radius: 12px; background: white;
  box-shadow: 0 8px 24px #18204b20; padding: 5px; white-space: normal; overflow-wrap: anywhere;
}
[role=option] { padding: 8px 10px; color: var(--text-primary); border-radius: 7px; cursor: pointer; }
[aria-selected=true] { color: #4338ca; background: #eef2ff; }
small, p { display: block; font-size: 12px; color: var(--text-muted); }
p { margin: 6px; }
@container (width < 535px) { .instruction { display: none; } }
</style>
