<script setup lang="ts">
import { computed, ref } from 'vue'
import { Palette, X } from '@lucide/vue'
import type { EdgeTarget } from '../utils/previewEdges'
import {
  edgePaintState, updateEdgePaint, edgeOperator, edgeOperators, updateEdgeOperator, routeStyles, type EdgePaint,
} from '../utils/editFlowchartNode'

const { source, target, background } = defineProps<{ source: string; background: string; target: EdgeTarget }>()
const emit = defineEmits<{ close: []; apply: [source: string, next: string] }>()
const { edge, wire } = target
const state = edgePaintState(source, edge)
const original = edgeOperator(source, edge)?.arrow
const lines = ['实线', '虚线', '粗线']
const arrows = ['无箭头', '单向', '双向']
const row = edgeOperators.findIndex(options => options.includes(original ?? '-->'))
const line = ref(row)
const arrow = ref(edgeOperators[row].indexOf(original ?? '-->'))
const operator = computed(() => edgeOperators[line.value][arrow.value])
const selected = ref<EdgePaint>()
const keepOriginal = ref(false)
const preserve = computed(() => keepOriginal.value && !selected.value)

// Mermaid 13 sets a 3.5-unit width on thick paths. Explicit linkStyle
// widths override the operator. Read the active theme from the rendered line.
const path = wire.previousElementSibling ?? wire
const stroke = getComputedStyle(path)
const normal = parseFloat(getComputedStyle(path.parentElement ?? path).strokeWidth)
const weight = path.getAttribute('stroke-width')
const initial = { color: '#ef4444', width: 3 }
const paint = computed(() => selected.value ?? state?.managed?.paint ?? (preserve.value
  ? { color: stroke.stroke, width: weight && weight !== '3.5' ? parseFloat(stroke.strokeWidth) : line.value === 2 ? 3.5 : normal }
  : initial))
// A theme can use an RGB stroke or a fractional weight. Only convert to the
// studio's hex and whole-pixel controls when the user edits one of them.
const color = computed(() => {
  if (paint.value.color.startsWith('#')) return paint.value.color
  const rgb = paint.value.color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  return rgb ? '#' + rgb.slice(1).map(n => Number(n).toString(16).padStart(2, '0')).join('') : initial.color
})
function customize(event: Event) {
  const field = event.target as HTMLInputElement
  const width = field.type === 'range' ? field.valueAsNumber : Math.round(paint.value.width)
  selected.value = { color: field.type === 'color' ? field.value : color.value, width: Math.min(6, Math.max(1, width)) }
}

type Route = typeof routeStyles[number]
function matchesRoute(route: Route) {
  return color.value === route.color && paint.value.width === 2 &&
    (original ? arrow.value === 1 && line.value === (route.dashed ? 1 : 0) : !route.dashed)
}
function chooseRoute(route: Route) {
  selected.value = { color: route.color, width: 2 }
  if (original) {
    line.value = route.dashed ? 1 : 0
    arrow.value = 1
  }
}
function save(reset = false) {
  let next = !reset && original && operator.value !== original ? updateEdgeOperator(source, edge, operator.value) : source
  if (next && (reset || !preserve.value)) next = updateEdgePaint(next, edge, reset ? null : paint.value)
  if (next === source) emit('close')
  else if (next) emit('apply', source, next)
}
</script>

<template>
  <dialog v-modal class="tool-dialog" aria-label="连线外观" @close="emit('close')">
    <header>
      <Palette :size="18" /><h2>连线外观</h2>
      <button class="dialog-close push-end" aria-label="关闭连线外观" @click="emit('close')"><X :size="17" /></button>
    </header>
    <section v-if="state">
      <svg role="img" :aria-label="original ? '连线预览 · ' + lines[line] + ' · ' + arrows[arrow] : '颜色与粗细预览'"
        width="100%" height="46" :style="{ color: paint.color, backgroundColor: background }" :class="{ transparent: background === 'transparent' }">
        <line x1="10%" y1="23" x2="90%" y2="23" stroke="currentColor" :stroke-width="paint.width"
          :stroke-dasharray="line === 1 ? '2 2' : undefined" />
        <svg v-if="original && arrow" x="90%" y="16" width="14" height="14"><path fill="currentColor" d="M0 0L14 7 0 14Z" /></svg>
        <svg v-if="original && arrow === 2" x="10%" y="16" width="14" height="14" style="transform: translateX(-14px)"><path fill="currentColor" d="M14 0L0 7 14 14Z" /></svg>
      </svg>
      <p v-if="!original">特殊连接符、加长线、内嵌标签或链式连线请在源码中调整线型。</p>
      <div role="group" aria-label="流程配色">
        <button v-for="route in routeStyles" :key="route.name" :aria-pressed="matchesRoute(route)"
          :disabled="route.dashed && !original" @click="chooseRoute(route)">
          <svg width="28" height="10" aria-hidden="true">
            <path d="M1 5H27" :stroke="route.color" stroke-width="2" :stroke-dasharray="route.dashed ? '4 3' : undefined" />
          </svg>
          {{ route.name }}{{ route.dashed ? ' · 虚线' : '' }}
        </button>
      </div>
      <template v-if="original">
        <div role="group" aria-label="线型">
          <button v-for="(name, i) in lines" :key="name" :aria-pressed="line === i" @click="line = i; keepOriginal = true">
            <svg width="34" height="10" aria-hidden="true"><path d="M1 5H33" stroke="currentColor"
              :stroke-width="i === 2 ? 4 : 1.5" :stroke-dasharray="i === 1 ? '4 3' : undefined" /></svg>{{ name }}
          </button>
        </div>
        <div role="group" aria-label="箭头">
          <button v-for="(name, i) in arrows" :key="name" :aria-pressed="arrow === i" @click="arrow = i; keepOriginal = true">
            <span aria-hidden="true">{{ ['—','→','↔'][i] }}</span>{{ name }}
          </button>
        </div>
      </template>
      <div class="colors" @input="customize">
        <label>线条颜色 <input :value="color" type="color"></label>
        <label>粗细 <input :value="paint.width" type="range" min="1" max="6"> {{ paint.width }} px</label>
      </div>
      <p>{{ preserve ? '已沿用原配色。调整颜色或粗细可覆盖。' : '仅切换线型或箭头时保留原配色。' }}{{ state.managed ? '恢复原样只移除工坊的颜色与粗细。' : '' }}</p>
    </section>
    <p v-else>无法唯一定位连线或确认样式顺序。请在源码中编辑分组、带 ID 的连线或自定义规则。</p>
    <footer class="dialog-actions">
      <button v-if="state?.managed" class="reset" @click="save(true)">恢复原样</button>
      <button @click="emit('close')">取消</button>
      <button v-if="state" class="primary" @click="save()">应用外观</button>
    </footer>
  </dialog>
</template>

<style scoped>
dialog { width: min(520px, calc(100vw - 32px)); }
section, dialog > p { display: grid; gap: 14px; padding: 16px 20px; }
p { margin: 0; font-size: 12px; color: var(--text-muted); line-height: 1.6; }
[role=img] { border-radius: 10px; border: var(--line); }
.transparent { background: linear-gradient(100deg, #f5f7fb 50%, #273449 50%); }
[role=group], [role=group] button, .colors, label { display: flex; gap: 8px; align-items: center; }
[role=group] button { flex: 1; justify-content: center; padding: 8px; border-radius: 8px; background: #f5f7fb; border: 1px solid transparent; color: #43516c; cursor: pointer; }
[role=group] button:hover:enabled, [role=group] button[aria-pressed=true] { color: #5046e5; background: #eef0ff; border-color: #b8b6fc; }
.colors { justify-content: space-between; }
.reset { margin-right: auto; }
</style>
