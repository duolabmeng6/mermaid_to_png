<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, MousePointer2, RotateCcw, SlidersHorizontal, X } from '@lucide/vue'
import { nodeColorPresets, type NodeColors } from '../utils/nodeColors'
import { hasNodeAppearance, type NodeStyle } from '../utils/nodeAppearance'

const props = defineProps<{
  source: string
  ids: string[]
  caption: string
  current: NodeStyle
  busy: boolean
}>()
const emit = defineEmits<{ apply: [change: NodeColors | 'resetColors']; custom: []; close: [] }>()
const canReset = computed(() => props.ids.length && hasNodeAppearance(props.source, props.ids, true))
const swatches = ref<HTMLButtonElement[]>([])
defineExpose({
  focus() {
    const choices = swatches.value
    const selected = choices.find(button => button.ariaPressed === 'true')
    const target = selected ?? choices[0]
    target?.focus({ preventScroll: true })
  },
})
const preview = ref<NodeColors>()
const sample = computed(() => preview.value ?? props.current)
function matches(colors: NodeColors) {
  const { fill, stroke, color } = props.current
  return fill === colors.fill && stroke === colors.stroke && color === colors.color
}
function paint(colors: Partial<NodeColors>) {
  return { backgroundColor: colors.fill, borderColor: colors.stroke, color: colors.color }
}
</script>

<template>
  <section class="node-colors" aria-label="节点颜色" @keydown.esc.stop.prevent="emit('close')">
    <div class="target" role="status">
      <span v-if="ids.length" class="sample" :style="paint(sample)" :title="caption">
        {{ ids.length === 1 ? caption : '已选 ' + ids.length + ' 个节点' }}
      </span>
      <span v-else class="hint"><MousePointer2 :size="14" />点选节点改色</span>
      <small>{{ ids.length ? '点击配色即可应用' : '按住 Shift 可多选' }}</small>
    </div>
    <div class="presets" role="group" aria-label="常用配色">
      <button v-for="({ name, colors }, i) in nodeColorPresets" ref="swatches" :key="name" type="button" class="swatch"
        :aria-label="name + '配色'" :aria-pressed="matches(colors)" :style="paint(colors)"
        :title="ids.length ? name + '配色 · 同时设置填充、边框和文字' : '请先点击图中的节点'"
        :disabled="!ids.length" :aria-disabled="busy"
        @keydown.left.exact.prevent="swatches.at(i - 1)?.focus()" @keydown.right.exact.prevent="swatches[(i + 1) % swatches.length]?.focus()"
        @mouseenter="preview = colors" @mouseleave="preview = undefined"
        @focus="preview = colors" @blur="preview = undefined"
        @click="!busy && emit('apply', colors)">
        <Check v-if="matches(colors)" :size="17" :stroke-width="2.5" /><span v-else aria-hidden="true">Aa</span>
      </button>
    </div>
    <button type="button" class="custom" aria-haspopup="dialog"
      :disabled="!ids.length" :aria-disabled="busy" title="单独修改填充色、边框色、文字色、字号和边框粗细"
      @click="!busy && emit('custom')"><SlidersHorizontal :size="14" />自定义</button>
    <button type="button" class="reset" :disabled="!canReset" :aria-disabled="busy"
      title="仅移除工坊设置的颜色，保留字号、边框粗细和手写样式"
      @click="!busy && emit('apply', 'resetColors')"><RotateCcw :size="14" />恢复原色</button>
    <button type="button" class="close" aria-label="关闭颜色工具" title="关闭颜色工具" @click="emit('close')">
      <X :size="16" />
    </button>
  </section>
</template>

<style scoped>
.node-colors {
  flex: none; display: flex; align-items: center; gap: 12px; padding: 8px 12px;
  border-bottom: var(--line); background: var(--surface);
}
.target { width: clamp(114px, 19cqw, 185px); flex: none; text-align: center; }
.hint, button { display: inline-flex; align-items: center; justify-content: center; gap: 5px; }
.hint { font-size: 12.5px; line-height: 24px; font-weight: 600; }
.sample {
  display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
  border: var(--line-strong); border-radius: 6px; background: var(--surface-soft);
  padding: 0 7px; font-size: 12px; line-height: 22px; font-weight: 600;
}
small { display: block; margin-top: 3px; color: var(--text-faint); font-size: 11px; line-height: 15px; }
.presets { display: flex; gap: 8px; padding-inline: 14px; border-inline: var(--line); }
button {
  padding: 0 8px; height: 30px; font-size: 12px; font-weight: 550; border-radius: 7px;
  white-space: nowrap; color: var(--text-secondary); border: 1px solid transparent;
  background: transparent; cursor: pointer;
}
button:disabled { opacity: .5; cursor: default; }
button:hover:enabled { color: var(--primary-strong); background: var(--surface-hover); }
button:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.swatch { width: 32px; font: 600 13px/1 system-ui, sans-serif; padding: 0; }
.swatch[aria-pressed=true], .swatch:hover:enabled { box-shadow: 0 0 0 2px white, 0 0 0 3px currentColor; }
.custom { border-color: var(--border-strong); }
.close { width: 30px; margin-left: auto; padding: 0; }
@container (width < 800px) {
  .node-colors { gap: 7px; padding-inline: 10px; }
  .presets { gap: 6px; padding-inline: 10px; }
  .swatch { width: 29px; }
  .reset { padding-inline: 4px; }
}
</style>
