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
const position = ref({ left: '0px', top: '0px', width: '180px', fontSize: '16px' })
let originalSource = ''
let anchor: SVGElement | null = null
let wire: SVGPathElement | null = null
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
  const width = Math.min(innerWidth - 24, Math.max(272, path ? 0 : rect.width + 40, Math.min(420, label.value.length * fontSize * .6)))
  const height = panel.value?.offsetHeight || 134
  const x = middle?.x ?? rect.x + rect.width / 2
  const y = middle?.y ?? rect.y + rect.height / 2
  const objects = [...(anchor.ownerSVGElement?.querySelectorAll('g.is-node-editable, g.edgeLabel') ?? [])]
    .map(el => el.getBoundingClientRect())
  // Keep the two ends readable even when the line between them is shorter
  // than the editor. Try beside the endpoints as well as beside the line.
  let left = x, right = x
  for (const r of objects) {
    if (r.bottom < y - height || r.top > y + height || r.right < x || r.left > x) continue
    left = Math.min(left, r.left)
    right = Math.max(right, r.right)
  }
  const pathBox = wire?.getBoundingClientRect()
  const candidates = [
    [x - width / 2, y - height - 12], [x - width / 2, y + 12],
    [x + 12, y - height / 2], [x - width - 12, y - height / 2],
    [right + 12, y - height / 2], [left - width - 12, y - height / 2],
    [x + 12, y - height - 12], [x - width - 12, y - height - 12],
    [x + 12, y + 12], [x - width - 12, y + 12],
  ]
  const best = candidates.map(([l, t]) => {
    const left = Math.max(12, Math.min(innerWidth - width - 12, l))
    const top = Math.max(10, Math.min(innerHeight - height - 10, t))
    const coversWire = pathBox && pathBox.right > left && pathBox.left < left + width &&
      pathBox.bottom > top && pathBox.top < top + height
    const cost = objects.reduce((sum, r) =>
      sum + Math.max(0, Math.min(r.right, left + width + 6) - Math.max(r.left, left - 6)) *
        Math.max(0, Math.min(r.bottom, top + height + 6) - Math.max(r.top, top - 6)), coversWire ? 1 : 0)
    return { left, top, cost }
  }).reduce((a, b) => b.cost < a.cost ? b : a)
  position.value = {
    left: best.left + 'px', top: best.top + 'px', width: width + 'px', fontSize: fontSize + 'px',
  }
}

function close(restoreFocus = false) {
  observer.disconnect()
  listeners?.abort()
  wire?.classList.remove('is-editing-edge')
  wire = null
  anchor = null
  if (restoreFocus) invoker?.focus({ preventScroll: true })
  invoker = null
  edge.value = null
}
function open(value: FlowchartEdge, element: SVGElement, trigger: SVGElement, hit: SVGPathElement) {
  close()
  invoker = trigger
  originalSource = props.source
  edge.value = { ...value }
  anchor = element
  wire = hit
  wire.classList.add('is-editing-edge')
  const text = getFlowchartEdgeLabel(props.source, value)
  label.value = text ?? ''
  error.value = text === null ? '无法定位连线，请在源码中编辑。' : ''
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
  <div v-if="edge" ref="panel" class="edge-inline-editor" role="group" aria-label="编辑连线" :style="position" @pointerdown.stop @dblclick.stop @keydown="keydown">
    <textarea ref="input" v-model="label" aria-label="连接线文字" placeholder="填写连线文字" maxlength="5000" rows="1" @input="track" />
    <div class="words" v-if="!error">
      <button type="button" v-for="word in ['通过','驳回','是','否','同意','拒绝']" :key="word"
        :class="{ chosen: label === word }" @click="label = word; save()">{{ word }}</button>
    </div>
    <div class="actions">
      <span v-if="error" role="alert">{{ error }}</span>
      <span v-else>Shift + Enter 换行</span>
      <button type="button" title="Esc 取消" @click="close(true)">取消</button>
      <button v-if="!error" class="save" type="button" title="Enter 保存" @click="save">保存</button>
    </div>
  </div>
</template>
<style scoped>
.edge-inline-editor {
  position: fixed; z-index: 1000; border: 1px solid var(--border-strong); border-radius: 13px; padding: 9px;
  background: var(--surface); box-shadow: 0 8px 28px #24346329, 0 1px 3px #24346312;
}
textarea {
  field-sizing: content; min-block-size: 40px; max-block-size: 240px; display: block;
  box-sizing: border-box; width: 100%; padding: 7px 10px; border: 1.5px solid #6366f1; border-radius: 7px;
  background: var(--surface); color: var(--text-primary); font: inherit; line-height: 1.4; text-align: center; resize: none;
}
textarea:focus { outline: 2px solid #e0e7ff; outline-offset: 0; }
.words { display: grid; grid-template-columns: repeat(6, 1fr); margin-block: 8px; gap: 4px; }
.actions { display: flex; align-items: center; gap: 5px; font: 11px/1.5 var(--font-sans); color: var(--text-faint); }
.actions span { margin-right: auto; }
[role=alert] { color: #b2384f; }
button { padding: 5px 3px; border: 0; border-radius: 6px; cursor: pointer; font: 500 12px/1.4 var(--font-sans); }
.words button { background: #f2f4fd; color: #464e80; }
.actions button { padding-inline: 12px; background: transparent; color: #475575; }
button:hover { color: #4338ca; background: #e0e7ff; }
.words .chosen, .actions .save { background: #514be0; color: white; }
.actions .save:hover { background: #4338ca; }
</style>
