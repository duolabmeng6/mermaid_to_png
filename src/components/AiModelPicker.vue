<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { Check, ChevronDown, LoaderCircle, RefreshCw } from '@lucide/vue'
import { isComposingKey } from '../utils/editorInteraction'

const props = defineProps<{ models: string[]; loading: boolean }>()
const value = defineModel<string>({ required: true })
const emit = defineEmits<{ refresh: []; edit: [] }>()
const input = ref<HTMLInputElement>()
const id = useId()
const expanded = ref(false)
const filtering = ref(false)
const cursor = ref(0)
const options = computed(() => {
  const term = filtering.value && value.value.trim().toLowerCase()
  return term ? props.models.filter(model => model.toLowerCase().includes(term)) : props.models
})
const visible = computed(() => expanded.value && options.value.length > 0)
const highlighted = computed(() => visible.value ? id + '-' + cursor.value : undefined)

function reveal() {
  nextTick(() => { if (highlighted.value) document.getElementById(highlighted.value)?.scrollIntoView({ block: 'nearest' }) })
}
function open(filter = false) {
  filtering.value = filter
  expanded.value = true
  cursor.value = filter ? 0 : Math.max(0, options.value.indexOf(value.value))
  reveal()
}
function choose(model: string) {
  emit('edit')
  value.value = model
  expanded.value = false
}
function toggle() {
  if (visible.value) expanded.value = false
  else {
    input.value?.focus()
    open()
    if (!options.value.length && !props.loading) emit('refresh')
  }
}
watch(() => props.models, () => {
  if (expanded.value) open(filtering.value)
})
function navigate(event: KeyboardEvent) {
  if (isComposingKey(event)) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (!visible.value) toggle()
    else {
      const size = options.value.length
      cursor.value = (cursor.value + (event.key === 'ArrowUp' ? -1 : 1) + size) % size
      reveal()
    }
  } else if (event.key === 'Escape' && visible.value) expanded.value = false
  else if (event.key === 'Enter') {
    if (visible.value) choose(options.value[cursor.value])
    else expanded.value = false
  } else return
  event.preventDefault()
  event.stopPropagation()
}
</script>

<template>
  <div class="model-row">
    <div class="model-field">
      <input ref="input" v-model="value" type="text" role="combobox" aria-label="模型名称" aria-autocomplete="list"
        :aria-expanded="visible" :aria-controls="id" :aria-activedescendant="highlighted" autocomplete="off"
        autocapitalize="off" spellcheck="false" maxlength="256" placeholder="选择模型或手动输入模型名称"
        @input="emit('edit'); open(true)" @click="open()" @blur="expanded = false" @keydown="navigate" />
      <button type="button" aria-label="选择模型" title="选择模型" @mousedown.prevent @click="toggle">
        <ChevronDown :size="16" />
      </button>
      <ul v-show="visible" :id="id" role="listbox" aria-label="可用模型" @mousedown.prevent>
        <li v-for="(model, i) in options" :id="id + '-' + i" :key="model" role="option"
          :aria-selected="model === value" :class="{ highlighted: i === cursor }" @pointermove="cursor = i" @click="choose(model)">
          <span :title="model">{{ model }}</span><Check v-if="model === value" :size="15" />
        </li>
      </ul>
    </div>
    <button class="refresh" type="button" title="从当前接口获取模型列表" :disabled="loading" @click="emit('refresh')">
      <LoaderCircle v-if="loading" :size="15" class="spinning" /><RefreshCw v-else :size="14" />获取模型
    </button>
  </div>
</template>

<style scoped>
.model-row, button, li { display: flex; align-items: center; gap: 7px; }
.model-field { position: relative; flex: 1; min-width: 0; }
input { width: 100%; height: 38px; padding: 0 36px 0 11px; border-radius: 8px; border: 1px solid var(--border-strong); color: var(--text-primary); font: 13px var(--font-sans); }
button { justify-content: center; border: 0; border-radius: 7px; background: transparent; color: var(--text-secondary); cursor: pointer; }
button:hover:enabled, li.highlighted { background: var(--surface-hover); }
.model-field button { position: absolute; right: 4px; top: 4px; width: 30px; height: 30px; }
.refresh { border: 1px solid var(--border-strong); height: 38px; padding-inline: 12px; font-size: 12.5px; font-weight: 550; }
.refresh:disabled { cursor: wait; }
ul { position: absolute; bottom: calc(100% + 6px); left: 0; right: 0; max-height: 186px; overflow-y: auto; margin: 0; padding: 5px; border: 1px solid var(--border-strong); border-radius: 10px; background: white; box-shadow: 0 8px 25px #101b3824; scrollbar-width: thin; z-index: 2; }
li { justify-content: space-between; padding: 8px; border-radius: 6px; cursor: pointer; color: var(--text-secondary); font-size: 13px; }
li span { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
li[aria-selected=true] { color: var(--primary-strong); font-weight: 600; }
</style>
