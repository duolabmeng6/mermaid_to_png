<script setup lang="ts">
import { useLazyDialog } from '../composables/useLazyDialog'
import { Palette, RotateCcw } from '@lucide/vue'
import { computed, ref } from 'vue'
import { hasNodeAppearance, nodeSizeLimits, type NodeStyle } from '../utils/nodeAppearance'
import type { NodeColors } from '../utils/nodeColors'

const props = defineProps<{ source: string }>()
const emit = defineEmits<{ apply: [change: NodeStyle | null]; closed: [] }>()
const { dialog, mounted, show, closed } = useLazyDialog(() => emit('closed'))
const colors = { fill: '填充色', stroke: '边框色', color: '文字色' } as const
const numbers = { strokeWidth: '边框粗细', fontSize: '字号' } as const
const caption = ref('')
const placeholder = ref('')
const initial = ref<NodeStyle>({})
const edits = ref<NodeStyle>({})
const canReset = ref(false)
const error = ref('')
let originalSource = ''

function open(ids: string[], current: NodeStyle, label: string) {
  originalSource = props.source
  caption.value = ids.length > 1 ? '已选 ' + ids.length + ' 个节点' : label
  placeholder.value = ids.length > 1 ? '多种值' : '原样'
  initial.value = current
  edits.value = {}
  canReset.value = hasNodeAppearance(props.source, ids)
  error.value = ''
  void show()
}

function hex(value?: string) {
  const match = value?.trim().match(/^#?([a-f\d]{3}|[a-f\d]{6})$/i)
  if (!match) return
  const digits = match[1].toLowerCase()
  return '#' + (digits.length === 3 ? digits.replace(/./g, '$&$&') : digits)
}
function color(key: keyof NodeColors) {
  return hex(edits.value[key]) ?? initial.value[key]
}
function setColor(key: keyof NodeColors, event: Event) {
  edits.value[key] = (event.target as HTMLInputElement).value.toUpperCase()
}
const current = computed(() => ({ ...initial.value, ...edits.value }))
function apply(reset = false) {
  if (props.source !== originalSource) { error.value = '源码已经变化，请关闭后重新打开节点外观。'; return }
  const change = { ...edits.value }
  if (!reset) {
    for (const key of Object.keys(colors) as (keyof NodeColors)[]) {
      if (change[key] === undefined) continue
      const value = hex(change[key])
      if (!value) { error.value = colors[key] + '请输入 3 位或 6 位十六进制色值。'; return }
      change[key] = value
    }
  }
  emit('apply', reset ? null : change)
  dialog.value?.close()
}
defineExpose({ open })
</script>

<template>
  <dialog v-if="mounted" ref="dialog" class="appearance-dialog" aria-labelledby="node-appearance-title" @close="closed">
    <form class="node-options" @submit.prevent="apply()" @input="error = ''">
      <h3 id="node-appearance-title"><Palette :size="19" aria-hidden="true" />节点外观</h3>
      <div class="sample-stage">
        <span class="color-preview" :style="{ backgroundColor: color('fill'), color: color('color'), borderColor: color('stroke'),
          borderWidth: (current.strokeWidth || 1) + 'px', fontSize: (current.fontSize || 16) + 'px' }">{{ caption }}</span>
      </div>
      <div class="fields">
        <div v-for="(name, key) in colors" :key="key">
          <label :for="'node-' + key">{{ name }}</label>
          <div class="color-field">
            <input :id="'node-' + key" type="color" :value="color(key) ?? '#ffffff'" :aria-label="name"
              :class="{ mixed: !color(key) }" @input="setColor(key, $event)" />
            <input type="text" :aria-label="name + ' HEX'" :placeholder="placeholder" autocomplete="off" spellcheck="false"
              :value="current[key]?.toUpperCase()" @input="setColor(key, $event)" @focus="($event.target as HTMLInputElement).select()" />
          </div>
        </div>
      </div>
      <div class="sizes">
        <label v-for="(name, key) in numbers" :key="key">{{ name }}（px）
          <input type="number" :value="current[key]" :placeholder="placeholder"
            v-bind="edits[key] === undefined ? { step: 'any' } : { ...nodeSizeLimits[key], required: true }"
            @input="edits[key] = ($event.target as HTMLInputElement).valueAsNumber" />
        </label>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-else>只应用修改过的项目。恢复默认会保留手写样式。</p>
      <div class="actions">
        <button type="button" :disabled="!canReset" @click="apply(true)"><RotateCcw :size="14" />恢复默认</button>
        <button type="button" @click="dialog?.close()">取消</button>
        <button type="submit" :disabled="!Object.keys(edits).length">应用外观</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.appearance-dialog { width: 480px; padding: 22px; }
.sample-stage {
  display: grid; grid-template-columns: minmax(0, 1fr); place-items: center; height: 110px; padding: 8px; border-radius: 10px; overflow: hidden;
  background: radial-gradient(#dfe3ef 1px, transparent 1px) center / 13px 13px var(--surface-soft);
}
.color-preview {
  max-width: 100%; padding: 9px 22px; border: 1px solid var(--border-strong); border-radius: 8px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.25; background: white;
}
.fields, .sizes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.sizes { grid-template-columns: 1fr 1fr; }
.color-field {
  display: flex; align-items: center; gap: 6px; margin-top: 7px; padding: 6px 9px;
  border: 1px solid var(--border-strong); border-radius: 8px;
}
.color-field:focus-within, .color-field:hover { border-color: var(--primary); }
.color-field input[type=color] { flex: none; width: 24px; height: 24px; padding: 0; border: 0; background: none; cursor: pointer; }
.color-field input::-webkit-color-swatch-wrapper { padding: 0; }
.color-field input::-webkit-color-swatch { border: 1px solid #0002; border-radius: 6px; }
.color-field input::-moz-color-swatch { border: 1px solid #0002; border-radius: 6px; }
.color-field input.mixed { background: linear-gradient(135deg, #e2e8f0 48%, #828ba5 49% 51%, white 52%); border-radius: 6px; }
.mixed::-webkit-color-swatch { background: transparent !important; }
.mixed::-moz-color-swatch { background: transparent !important; }
.color-field input[type=text] { min-width: 0; padding: 0; border: 0; border-radius: 0; font: 13px ui-monospace, monospace; }
.color-field input[type=text]:focus-visible { outline: 0; }
.actions button:first-child { display: inline-flex; align-items: center; gap: 5px; margin-right: auto; border-color: transparent; }
.actions button:disabled { opacity: .45; cursor: default; }
</style>
