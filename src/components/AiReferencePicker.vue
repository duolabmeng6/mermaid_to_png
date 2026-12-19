<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { Check, ChevronDown, FileCode2, FilePlus2, Layers2 } from '@lucide/vue'

type Choice = 'editor' | 'previous' | 'none'
const props = defineProps<{ selected: Choice; editor: boolean; index: number; previous: boolean; disabled: boolean }>()
const emit = defineEmits<{ select: [choice: Choice] }>()
const open = ref(false)
const trigger = ref<HTMLButtonElement>()
const choices = ref<HTMLElement>()
const items = computed(() => ({
  previous: { icon: Layers2, label: '继续上一版', hint: '沿用最近一次预览成功的图表', visible: props.previous },
  editor: { icon: FileCode2, label: '引用当前图' + (props.index ? ' · ' + props.index : ''), hint: '跟随编辑器里当前图的最新改动', visible: props.editor },
  none: { icon: FilePlus2, label: '从头绘制', hint: '不附带图表或之前的对话', visible: true },
}))
const current = computed(() => items.value[props.selected])

function toggle() {
  open.value = !open.value
  if (open.value) nextTick(() => choices.value?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus())
}
function move(step: number) {
  const buttons = Array.from(choices.value!.querySelectorAll<HTMLButtonElement>('button:not([hidden])'))
  const index = buttons.findIndex(button => button === document.activeElement)
  buttons[(index + step + buttons.length) % buttons.length].focus()
}
function blur(event: FocusEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) open.value = false
}
function escape(event: KeyboardEvent) {
  if (!open.value) return
  event.stopPropagation()
  event.preventDefault()
  open.value = false
  trigger.value?.focus()
}
</script>

<template>
  <div class="reference" @focusout="blur" @keydown.esc="escape">
    <button ref="trigger" class="attachment" type="button" :disabled="disabled" :aria-expanded="open"
      :aria-label="'参考图，' + current.label" :title="current.hint + '，点击切换'" :class="{ active: selected !== 'none' }"
      @mousedown.prevent @click="toggle" @keydown.down.prevent="toggle">
      <component :is="current.icon" :size="14" />{{ current.label }}<ChevronDown :size="13" />
    </button>
    <div v-if="open" ref="choices" role="group" aria-label="选择参考图" class="choices"
      @keydown.up.prevent="move(-1)" @keydown.down.prevent="move(1)">
      <button v-for="(item, id) in items" :key="id" type="button" :hidden="!item.visible"
        :aria-label="item.label" :aria-description="item.hint" :aria-pressed="selected === id"
        @mousedown.prevent @click="open = false; emit('select', id)">
        <component :is="item.icon" :size="16" />
        <span>{{ item.label }}<small>{{ item.hint }}</small></span>
        <Check v-if="selected === id" :size="15" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.reference { position: relative; }
button[hidden] { display: none; }
button {
  display: flex; align-items: center; gap: 5px; border: 0; border-radius: 8px; padding: 6px 8px;
  color: var(--text-secondary); background: var(--surface-soft); cursor: pointer; font-size: 11.5px; white-space: nowrap;
}
button:disabled { cursor: default; opacity: .6; }
.attachment.active, .choices [aria-pressed=true] { color: #4c49cb; background: #eeefff; }
.attachment[aria-expanded=true] svg:last-child { rotate: 180deg; }
.choices {
  position: absolute; left: 0; bottom: calc(100% + 7px); width: 230px; padding: 5px; background: white;
  border: 1px solid var(--border); border-radius: 13px; box-shadow: 0 6px 26px #1b20501c, 0 2px 6px #1b20500a;
}
.choices button { width: 100%; background: white; text-align: left; gap: 10px; padding: 9px 10px; font-size: 12.5px; font-weight: 550; }
button:hover:enabled { color: var(--primary-strong); background: var(--surface-hover); }
span { flex: 1; }
small { display: block; margin-top: 3px; font-size: 11.5px; color: var(--text-muted); font-weight: 400; }
</style>
