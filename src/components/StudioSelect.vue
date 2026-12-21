<script lang="ts">
import type { Component } from 'vue'

export interface StudioOption<T extends string | number> {
  value: T
  label: string
  group?: string
  hint?: string
  colors?: readonly string[]
  sample?: string
  icon?: Component
  depth?: number
}
</script>

<script setup lang="ts" generic="T extends string | number">
import { computed, nextTick, ref, watch } from 'vue'
import { Check, ChevronDown, Palette } from '@lucide/vue'
import { useFloatingPanel } from '../composables/useFloatingPanel'
import { isComposingKey } from '../utils/editorInteraction'

const props = defineProps<{
  label: string
  modelValue: T | null
  options: readonly StudioOption<T>[]
  disabled?: boolean
  compact?: boolean
  palette?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()
const { id, trigger, panel, open, close, native } = useFloatingPanel()
const cursor = ref(0)
const selected = computed(() => props.options.findIndex(item => item.value === props.modelValue))
const choice = computed(() => props.options[selected.value])
const groups = computed(() => {
  const groups: { title: string; start: number; items: StudioOption<T>[] }[] = []
  props.options.forEach((item, i) => {
    const title = item.group ?? ''
    if (groups.at(-1)?.title !== title) groups.push({ title, start: i, items: [] })
    groups.at(-1)!.items.push(item)
  })
  return groups
})
const itemId = (index: number) => id + '-item-' + index
let typed = ''
let typedAt = 0

function focus() { trigger.value?.focus({ preventScroll: true }) }
defineExpose({ focus })
function highlight(index: number) {
  cursor.value = Math.min(props.options.length - 1, Math.max(0, index))
  nextTick(() => {
    if (open.value) panel.value?.querySelector('.highlighted')?.scrollIntoView({ block: 'nearest' })
  })
}
function show() {
  if (props.disabled || !props.options.length) return
  focus()
  open.value = true
  typed = ''
  highlight(selected.value)
}
function choose(index: number) {
  const item = props.options[index]
  if (!item || props.disabled) return
  close(true)
  if (item.value !== props.modelValue) emit('update:modelValue', item.value)
}
function vertical(direction: number) {
  if (!props.palette) return cursor.value + direction
  const row = groups.value.find(group => group.start + group.items.length > cursor.value)!
  const start = row.start + 2 * Math.floor((cursor.value - row.start) / 2)
  const column = cursor.value - start
  if (direction === 1 && start + 2 >= row.start + row.items.length) {
    const next = row.start + row.items.length
    return next === props.options.length ? cursor.value : next + column
  }
  if (direction === -1 && start === row.start) {
    const prev = groups.value[groups.value.indexOf(row) - 1]
    if (!prev) return cursor.value
    return row.start - (prev.items.length % 2 ? 1 : 2 - column)
  }
  return Math.min(cursor.value + 2 * direction, row.start + row.items.length - 1)
}
function navigate(event: KeyboardEvent) {
  if (isComposingKey(event) || event.metaKey || event.ctrlKey) return
  const key = event.key
  if (key === 'Tab') { close(); return }
  if (key === 'Escape') {
    if (!open.value) return
    close(true)
  } else if (key === ' ' || key === 'Enter') {
    if (!event.repeat) open.value ? choose(cursor.value) : show()
  } else if (key === 'ArrowDown' || key === 'ArrowUp') {
    if (!open.value) show()
    else highlight(vertical(key === 'ArrowDown' ? 1 : -1))
  } else if (open.value && (key === 'Home' || key === 'End')) {
    highlight(key === 'Home' ? 0 : props.options.length - 1)
  } else if (open.value && props.palette && (key === 'ArrowLeft' || key === 'ArrowRight')) {
    highlight(cursor.value + (key === 'ArrowRight' ? 1 : -1))
  } else if (key.length === 1 && !event.altKey && !event.repeat) {
    if (!open.value) show()
    const now = performance.now()
    typed = (now - typedAt < 750 ? typed : '') + key.toLocaleLowerCase()
    typedAt = now
    const index = props.options.findIndex(item => item.label.toLocaleLowerCase().startsWith(typed))
    if (index >= 0) highlight(index)
  } else return
  event.preventDefault()
  event.stopPropagation()
}
watch(() => [props.disabled, props.options.length, props.modelValue], () => {
  if (props.disabled || !props.options.length) close()
  else if (open.value) highlight(selected.value)
})
</script>

<template>
  <div class="studio-select" :class="{ compact, palette }">
    <button ref="trigger" type="button" class="select-trigger" role="combobox" aria-haspopup="listbox"
      :aria-label="label" :aria-expanded="open" :aria-controls="open ? id : undefined"
      :aria-activedescendant="open ? itemId(cursor) : undefined" :aria-describedby="id + '-value'"
      :title="choice?.hint || choice?.label" :disabled="disabled || !options.length" :value="modelValue ?? ''"
      @click="open ? close() : show()" @keydown="navigate">
      <span v-if="choice?.colors" class="dots" aria-hidden="true">
        <i v-for="color in choice.colors" :key="color" :style="{ background: color }" />
      </span>
      <span v-else-if="choice?.sample" class="sample" :style="{ backgroundColor: choice.sample }" aria-hidden="true" />
      <span :id="id + '-value'" class="option-label">{{ choice?.label ?? '请选择' }}</span>
      <ChevronDown class="chevron" :size="14" aria-hidden="true" />
    </button>
    <div v-if="open" ref="panel" class="choice-panel" :popover="native ? 'auto' : undefined" @mousedown.prevent>
      <div :id="id" class="choice-list" role="listbox" :aria-label="label + '选项'">
        <div v-for="group in groups" :key="group.start" :role="group.title ? 'group' : 'presentation'"
          :aria-label="group.title || undefined">
          <div v-if="group.title" class="group-title" aria-hidden="true">{{ group.title }}</div>
          <div class="choice-grid" role="presentation">
            <div v-for="(item, index) in group.items" :id="itemId(group.start + index)" :key="item.value"
              role="option" :data-value="item.value" :aria-label="item.label" :aria-description="item.hint"
              :aria-selected="modelValue === item.value" :title="item.label"
              :class="{ highlighted: cursor === group.start + index }"
              :style="item.depth ? { paddingLeft: 10 + Math.min(item.depth, 8) * 12 + 'px' } : undefined"
              @pointermove="cursor = group.start + index" @click="choose(group.start + index)">
              <span v-if="item.colors" class="swatch" :style="{ background: item.sample }" aria-hidden="true">
                <i v-for="color in item.colors" :key="color" :style="{ background: color }" />
              </span>
              <span v-else-if="item.sample" class="sample" :style="{ backgroundColor: item.sample }" aria-hidden="true" />
              <component :is="item.icon" v-else-if="item.icon" :size="16" aria-hidden="true" />
              <span class="option-label">{{ item.label }}</span>
              <Check v-if="modelValue === item.value" class="tick" :size="15" :stroke-width="2.6" aria-hidden="true" />
            </div>
          </div>
        </div>
      </div>
      <div v-if="palette" class="theme-hint"><Palette :size="14" aria-hidden="true" />{{ options[cursor]?.hint }}</div>
    </div>
  </div>
</template>

<style scoped>
.studio-select { min-width: 0; width: 100%; }
.select-trigger, [role=option], .theme-hint, .group-title, .dots, .swatch { display: flex; align-items: center; }
.select-trigger {
  width: 100%; min-width: 0; height: 38px; gap: 8px; padding: 0 11px; text-align: left;
  border: 1px solid var(--border-strong); color: var(--text-primary); border-radius: 9px;
  background: var(--surface); font: 500 13px/1.4 var(--font-sans); cursor: pointer;
  transition: border-color .14s, box-shadow .14s;
}
.select-trigger:enabled:hover { border-color: #b3b4e9; }
.select-trigger:disabled { opacity: .55; cursor: not-allowed; }
.select-trigger:is([aria-expanded=true], :focus-visible) {
  outline: none; border-color: #817df5; box-shadow: 0 0 0 3px #6159ed1b;
}
.chevron { color: var(--text-muted); flex: none; margin-left: auto; transition: transform .14s; }
[aria-expanded=true] .chevron { color: var(--primary-strong); transform: rotate(180deg); }
.compact { width: var(--choice-width, 88px); }
.compact .select-trigger { padding: 0 7px; height: 30px; font-size: 12px; gap: 5px; border-radius: 7px; color: var(--text-secondary); }
.palette.compact { width: 154px; }
.option-label { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.choice-panel {
  position: fixed; inset: auto; z-index: 100; margin: 0; padding: 0; overflow: hidden;
  width: 162px; max-width: calc(100vw - 20px); border-radius: 13px; border: 1px solid var(--border-strong);
  background: white; color: var(--text-secondary); font: 500 13px/1.4 var(--font-sans); white-space: normal;
  box-shadow: 0 14px 38px #19234a20, 0 2px 7px #1827440c;
}
.choice-panel:is(:not([popover]), :popover-open) { display: flex; flex-direction: column; }
.choice-list { overflow-y: auto; min-height: 0; padding: 6px; scrollbar-width: thin; overscroll-behavior: contain; }
.choice-grid { display: grid; gap: 2px; grid-template-columns: minmax(0, 1fr); }
.palette .choice-panel { width: 430px; }
.palette .choice-list { padding: 5px 10px 10px; }
.palette .choice-grid { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 3px 6px; }
.group-title { gap: 12px; margin: 10px 7px 6px; color: #69728b; font-size: 11px; font-weight: 650; }
.group-title::after { content: ''; height: 1px; background: #edf0f6; flex: 1; }
[role=option] {
  gap: 9px; cursor: pointer; user-select: none; min-height: 35px; padding: 6px 10px; border-radius: 8px;
  font-variant-numeric: tabular-nums;
}
[role=option] svg { flex: none; }
.palette [role=option] { min-height: 38px; padding-inline: 8px; }
[role=option].highlighted { background: var(--surface-hover); color: var(--text-primary); }
[role=option][aria-selected=true] { background: #eeedff; color: var(--primary-strong); font-weight: 600; }
[role=option].highlighted[aria-selected=true] { box-shadow: inset 0 0 0 1px #c8c6fc; }
.tick { margin-left: auto; }
.swatch, .dots, .sample { flex: none; }
.dots { gap: 2px; }
.dots i, .swatch i { display: block; box-shadow: inset 0 0 0 1px #1b284326; }
.dots i { width: 10px; height: 10px; border-radius: 50%; }
.swatch { position: relative; gap: 6px; padding: 6px 4px; border-radius: 6px; box-shadow: inset 0 0 0 1px #17223b1a; }
.swatch::before { content: ""; position: absolute; inset-inline: 8px; height: 1px; background: #8590aa; }
.swatch i { position: relative; width: 10px; height: 10px; border-radius: 3px; }
.swatch i:nth-child(2) { transform: rotate(45deg); border-radius: 2px; }
.swatch i:last-child { border-radius: 50%; }
.sample { width: 15px; height: 15px; border-radius: 4px; border: 1px solid #25314b28; }
.sample[style*="transparent"] { background-image: conic-gradient(#d6dcea 25%, white 0 50%, #d6dcea 0 75%, white 0); background-size: 7px 7px; }
.theme-hint { flex: none; gap: 8px; padding: 10px 17px; font-size: 12px; color: var(--text-muted); background: var(--surface-soft); border-top: 1px solid var(--border); }
.theme-hint svg { color: var(--primary-strong); }
@media (prefers-reduced-motion: reduce) { .chevron, .select-trigger { transition: none; } }
@media (forced-colors: active) { .highlighted { outline: 1px solid Highlight; outline-offset: -1px; } }
</style>
