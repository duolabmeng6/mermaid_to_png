<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue'
import { ArrowRight, CornerLeftUp, Search, Waypoints, X } from '@lucide/vue'
import { isComposingKey } from '../utils/editorInteraction'
import { useOptionWindow } from '../composables/useListWindow'
import { connectionChoices, suggestedReview } from '../utils/flowReview'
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
const query = ref('')
const open = ref(false)
const index = ref(0)
const graph = computed(() => flowchartStructure(props.source))
const suggestion = computed(() => {
  const id = suggestedReview(graph.value, props.from)
  return id && props.nodes.find(n => n.id === id)
})
const choices = computed(() => connectionChoices(props.from, props.nodes, graph.value))
const matches = computed(() => {
  const value = query.value.trim().toLocaleLowerCase()
  return value ? choices.value.filter(item => item.search.includes(value)) : choices.value
})
const { list, rows, start, padding, pageSize, alignCursor } =
  useOptionWindow(() => matches.value, 46, () => index.value, i => { index.value = i })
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
})
onMounted(() => field.value?.focus({ preventScroll: true }))
function keydown(event: KeyboardEvent) {
  if (isComposingKey(event)) return
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('cancel')
    return
  }
  if (event.target !== field.value || event.metaKey || event.ctrlKey || event.altKey) return
  const key = event.key
  if (key === 'Enter') {
    event.preventDefault()
    if (!open.value) open.value = true
    else if (!event.repeat && alignCursor()) emit('choose', matches.value[index.value]!.value)
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'].includes(key)) return
  event.preventDefault()
  const step = key.startsWith('Page') ? pageSize() : 1
  const next = index.value + (key.endsWith('Down') ? step : -step)
  index.value = open.value ? Math.max(0, Math.min(matches.value.length - 1, next)) : 0
  open.value = true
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
      <div v-if="open" :id="listId" ref="list" class="results" role="listbox" aria-label="可连接的节点"
        @mousedown.prevent @scroll.passive="alignCursor">
        <ul v-if="matches.length" role="presentation" :style="padding">
          <li v-for="(item, i) of rows" :id="listId + '-' + (start + i)" :key="item.value" role="option"
            :aria-selected="start + i === index" :aria-posinset="start + i + 1" :aria-setsize="matches.length"
            :title="item.hint ? item.label + ' · ' + item.hint : item.label"
            @pointermove="index = start + i" @click="emit('choose', item.value)">
            <span>{{ item.label }}</span><small v-if="item.hint">{{ item.hint }}</small>
          </li>
        </ul>
        <p v-else role="status">{{ emptyMessage }}</p>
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
  padding: 4px 12px; font-size: 13px; color: #4338ca; background: #f2f4ff; container-type: size;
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
@container (height < 58px) and (width < 850px) { .back-link + .instruction { display: none; } }
button:hover { background: #e2e7ff; }
.results {
  position: absolute; inset: calc(100% + 6px) -1px auto; min-width: min(220px, 48cqw); max-height: min(40vh, 280px);
  overflow: auto; overscroll-behavior: contain; border: 1px solid #dde3ef; border-radius: 12px; background: white;
  box-shadow: 0 8px 24px #18204b20; overflow-anchor: none; white-space: normal; overflow-wrap: anywhere;
}
ul { height: var(--list-height); margin: 0; padding: var(--before) 4px 0; list-style: none; overflow: clip; }
li span { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
li:has(small) span, small { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
[role=option] { display: flex; flex-direction: column; justify-content: center; height: var(--row-height); line-height: 19px; padding: 0 10px; color: var(--text-primary); border-radius: 7px; cursor: pointer; }
[aria-selected=true] { color: #4338ca; background: #eef2ff; }
small, p { display: block; font-size: 12px; color: var(--text-muted); }
p { margin: 6px; }
@container (height < 58px) and (width < 535px) { .instruction { display: none; } }
/* Split view already reserves two toolbar rows. Keep the click/escape
   instructions in the second row without shifting the canvas. */
@container (height >= 58px) {
  .link-targets > :not(.instruction) { margin-bottom: 21px; }
  .instruction { position: absolute; inset: auto 12px calc(50% - 29px); line-height: 16px; }
}
</style>
