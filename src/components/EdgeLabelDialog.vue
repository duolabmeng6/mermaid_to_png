<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { getFlowchartEdgeLabel, type FlowchartEdge } from '../utils/editFlowchartNode'
import { isComposingKey } from '../utils/editorInteraction'
const props = defineProps<{ source: string }>()
const emit = defineEmits<{ apply: [edge: FlowchartEdge, label: string] }>()
const input = ref<HTMLTextAreaElement | null>(null)
const panel = ref<HTMLDivElement | null>(null)
const label = ref('')
const error = ref('')
const edge = ref<FlowchartEdge | null>(null)
const onRight = ref(false)
const position = ref({ left: '0px', top: '0px', width: '180px', fontSize: '16px' })
let originalSource = ''
let anchor: SVGElement | null = null
let originalOpacity = ''
let invoker: SVGElement | null = null
let listeners: AbortController | undefined
const observer = new ResizeObserver(track)
function track() {
  if (!anchor?.isConnected) { close(); return }
  const rect = anchor.getBoundingClientRect()
  const path = anchor instanceof SVGPathElement ? anchor : null
  const matrix = path?.getScreenCTM()
  const middle = path && matrix ? path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(matrix) : null
  const text = anchor.querySelector('text')
  const font = text ? parseFloat(getComputedStyle(text).fontSize) : 16
  const scale = anchor instanceof SVGGraphicsElement ? anchor.getScreenCTM()?.a ?? 1 : 1
  const fontSize = Math.max(12, Math.min(36, font * Math.abs(scale)))
  const width = Math.min(innerWidth - 24, Math.max(180, path ? 0 : rect.width + 28, Math.min(420, label.value.length * fontSize * .6)))
  onRight.value = (middle?.x ?? rect.x + rect.width / 2) >= innerWidth / 2
  const y = middle?.y ?? rect.y
  const height = (panel.value?.offsetHeight || 110)
  const above = y - height - 12
  const below = y + 12
  const center = middle?.x ?? rect.x + rect.width / 2
  const left = Math.max(12, Math.min(innerWidth - width - 12, center - width / 2))
  const nodes = [...(anchor.ownerSVGElement?.querySelectorAll('g.is-node-editable') ?? [])].map(el => el.getBoundingClientRect())
  const candidates = [above, below].map(top => Math.max(10, Math.min(innerHeight - height - 10, top)))
  const cost = (top: number) => nodes.reduce((sum, r) => sum + Math.max(0, Math.min(r.right,left+width)-Math.max(r.left,left)) *
    Math.max(0, Math.min(r.bottom,top+height)-Math.max(r.top,top)),0)
  position.value = {
    left: `${Math.max(12, Math.min(innerWidth - width - 12, (middle?.x ?? rect.x + rect.width / 2) - width / 2))}px`,
    top: `${cost(candidates[0]) <= cost(candidates[1]) ? candidates[0] : candidates[1]}px`,
    width: `${width}px`, fontSize: `${fontSize}px`,
  }
}

function close(restoreFocus = false) {
  observer.disconnect()
  listeners?.abort()
  if (anchor) anchor.style.opacity = originalOpacity
  anchor = null
  if (restoreFocus) invoker?.focus({ preventScroll: true })
  invoker = null
  edge.value = null
}
function open(value: FlowchartEdge, element: SVGElement, trigger: SVGElement) {
  close()
  invoker = trigger
  originalSource = props.source
  edge.value = { ...value }
  anchor = element
  originalOpacity = element.style.opacity
  const text = getFlowchartEdgeLabel(props.source, value)
  label.value = text ?? ''
  error.value = text === null ? '无法定位连线，请在源码中编辑。' : ''
  if (element.classList.contains('is-edge-label-editable')) element.style.opacity = '0'
  track()
  listeners = new AbortController()
  const options = { capture: true, signal: listeners.signal }
  document.addEventListener('pointerdown', outside, options)
  document.addEventListener('scroll', track, options)
  window.addEventListener('resize', track, options)
  void nextTick(() => {
    if (!panel.value || !anchor) return
    // Measure the mounted preset rows before the first paint, including wrapped hints.
    track()
    if (!anchor || !panel.value) return
    observer.observe(panel.value)
    if (anchor.ownerSVGElement) observer.observe(anchor.ownerSVGElement)
    input.value?.focus()
    input.value?.select()
  })
}
function save() {
  if (originalSource !== props.source) { error.value = '源码已变化，请按 Esc 取消后重试。'; return }
  if (!edge.value || error.value) return
  const value = edge.value
  const text = label.value
  close()
  if (getFlowchartEdgeLabel(originalSource, value) !== text) emit('apply', value, text)
}
function outside(event: PointerEvent) {
  if (event.target instanceof Node && !panel.value?.contains(event.target)) save()
}
function keydown(event: KeyboardEvent) {
  event.stopPropagation()
  if (isComposingKey(event)) return
  if (event.key === 'Escape') { event.preventDefault(); close(true) }
  if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); save() }
}
onBeforeUnmount(close)
defineExpose({ open, close })
</script>
<template>
  <div v-if="edge" ref="panel" class="edge-inline-editor" :class="{ 'is-editing-right': onRight }" :style="position" @pointerdown.stop @dblclick.stop @keydown="keydown">
    <textarea ref="input" v-model="label" aria-label="连接线文字" maxlength="5000" rows="1" @input="track" />
    <div class="words" v-if="!error">
      <button type="button" v-for="word in ['通过','驳回','是','否','同意','拒绝']" :key="word"
        @click="label = word; save()">{{ word }}</button>
    </div>
    <div class="hint"><span v-if="error" role="alert">{{ error }}</span><span v-else>Enter 保存 · Shift+Enter 换行 · Esc 取消</span></div>
  </div>
</template>
<style scoped>
.edge-inline-editor { position: fixed; z-index: 1000; }
textarea { field-sizing: content; min-block-size: 40px; max-block-size: 240px; display: block; box-sizing: border-box; width: 100%; padding: 7px 10px; border: 1.5px solid #6366f1; border-radius: 7px; outline: none; background: var(--surface, white); color: var(--text-primary, #172554); font: inherit; line-height: 1.4; text-align: center; resize: none; box-shadow: 0 3px 14px #3730a31a; }
.hint { margin-top: 5px; font: 11px/1.5 var(--font-sans); text-align: center; color: var(--text-faint); background: var(--surface); border-radius: 4px; }
[role=alert] { color: #b2384f; }
.words { display:grid; grid-template-columns:repeat(3,1fr); background:white; padding:4px; gap:3px; border-radius:8px; box-shadow:0 4px 12px #2222 }
.words button { padding:4px; border:0; background:#f2f4fd; color:#464e80; border-radius:5px; cursor:pointer; font-size:12px }
.words button:hover { background:#514be0; color:white }
</style>
