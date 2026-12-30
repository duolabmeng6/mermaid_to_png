<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { Minus, Plus, Scan } from '@lucide/vue'
import { flowElements } from '../utils/flowElements'
import type { FlowGraph } from '../utils/flowRun'
import type { RenderedMermaidDiagram } from '../composables/useMermaidRenderer'

const props = defineProps<{
  image: RenderedMermaidDiagram
  graph?: Pick<FlowGraph, 'labels' | 'edges'>
  nodes?: ReadonlyMap<string, string>
  links?: ReadonlyMap<number, string>
  current?: string
  defaultMark?: 'muted'
  branches?: readonly number[]
  compact?: boolean
}>()
const emit = defineEmits<{ mismatch: []; node: [id: string]; link: [index: number] }>()
const stage = ref<HTMLElement>()
const paper = ref<HTMLElement>()
const zoom = ref(1)
const offset = ref({ x: 0, y: 0 })
let elements: ReturnType<typeof flowElements> | undefined
const id = useId()
// Use only the renderer's SVG, never a file or model response. Namespace the
// copy so it cannot change the editor's styles or markers behind the dialog.
const markup = computed(() => {
  const svg = props.image.svg
  const original = svg.match(/<svg\b[^>]*\bid="(mermaid-diagram-\d+-\d+)"/)?.[1]
  return original ? svg.replaceAll(original, 'viewer-' + id) : svg
})
const style = computed(() => ({
  width: props.image.dimensions.width + 'px', height: props.image.dimensions.height + 'px',
  transform: 'translate(' + offset.value.x + 'px,' + offset.value.y + 'px) scale(' + zoom.value + ')',
}))

let viewMode: 'fit' | 'follow' | 'manual' = 'fit'
function fit(follow = false) {
  viewMode = follow ? 'follow' : 'fit'
  const view = stage.value!
  const { width, height } = props.image.dimensions
  if (!view.clientWidth || !view.clientHeight) return
  const pad = props.compact ? 20 : 48
  const ratio = Math.min((view.clientWidth - pad) / width, (view.clientHeight - pad - (props.compact ? 0 : 42)) / height)
  zoom.value = Math.max(follow && ratio < .65 ? .9 : .001, Math.min(1.35, ratio))
  offset.value = { x: (view.clientWidth - width * zoom.value) / 2, y: (view.clientHeight - (props.compact ? 0 : 42) - height * zoom.value) / 2 }
}
function scale(factor: number, x?: number, y?: number) {
  viewMode = 'manual'
  const view = stage.value!
  const old = zoom.value
  zoom.value = Math.min(5, Math.max(Math.min(old, .05), old * factor))
  const ratio = zoom.value / old
  const anchor = (center: number, value: number) => center + (value - center) * ratio
  offset.value = { x: anchor(x ?? view.clientWidth / 2, offset.value.x), y: anchor(y ?? view.clientHeight / 2, offset.value.y) }
}
function wheel(event: WheelEvent) {
  const box = stage.value!.getBoundingClientRect()
  scale(event.deltaY > 0 ? .86 : 1 / .86, event.clientX - box.left, event.clientY - box.top)
}
let highlighted: SVGElement | undefined
function focusChange(id: string, edge?: number) {
  highlighted?.removeAttribute('data-located')
  highlighted = edge === undefined ? elements?.nodes.get(id) : elements?.links.get(edge)?.[0]
  highlighted?.setAttribute('data-located', 'true')
  if (highlighted) focusElement(highlighted, true, edge !== undefined)
}
function focusNode(id?: string, center = false) {
  const node = id && elements?.nodes.get(id)
  if (node) focusElement(node, center)
}
function focusElement(node: SVGElement, center: boolean, line = false) {
  if (!stage.value) return
  const view = stage.value.getBoundingClientRect()
  let rect = node.getBoundingClientRect()
  let ratio = center ? Math.max(1, zoom.value) / zoom.value : 1
  const { branches, current, graph } = props
  // Include outgoing labels and targets when they fit. A distant return edge
  // must not shrink the entire chart, or undo a manual zoom.
  if (elements && graph && branches && branches.length > 1 && node.dataset.id === current) {
    let { left, top, right, bottom } = rect
    for (const i of branches) {
      for (const part of [elements.nodes.get(graph.edges[i].to), elements.links.get(i)?.[1]]) {
        if (!part) continue
        const r = part.getBoundingClientRect()
        left = Math.min(left, r.left); top = Math.min(top, r.top)
        right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom)
      }
    }
    const fit = Math.min((view.width - 48) / (right - left), (view.height - 90) / (bottom - top))
    if (fit >= 1 || (viewMode === 'follow' && fit * zoom.value >= .65)) {
      rect = new DOMRect(left, top, right - left, bottom - top)
      ratio = Math.min(1, fit)
    }
  }
  if (!center && rect.left >= view.left + 24 && rect.right <= view.right - 24 &&
      rect.top >= view.top + 24 && rect.bottom <= view.bottom - 62) return
  if (line) ratio = Math.min(ratio, Math.max(1, view.width - 48) / (rect.width || 1),
    Math.max(1, view.height - 48) / (rect.height || 1))
  zoom.value *= ratio
  offset.value = {
    x: view.width / 2 - (rect.left - view.left - offset.value.x + rect.width / 2) * ratio,
    y: (view.height - (props.compact ? 0 : 42)) / 2 - (rect.top - view.top - offset.value.y + rect.height / 2) * ratio,
  }
}
defineExpose({ focusNode, focusChange })

let drag: { id: number; x: number; y: number; target: Element } | undefined
function down(event: PointerEvent) {
  if (event.button || !event.isPrimary) return
  stage.value?.setPointerCapture(event.pointerId)
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, target: event.target as Element }
}
function move(event: PointerEvent) {
  if (event.pointerId !== drag?.id || !(event.buttons & 1)) return
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y
  if (Math.abs(dx) + Math.abs(dy) < 3) return
  if (!props.graph) viewMode = 'manual'
  offset.value = { x: offset.value.x + dx, y: offset.value.y + dy }
  drag = { id: drag.id, x: event.clientX, y: event.clientY, target: stage.value! }
}
function up(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return
  const target = drag.target.closest<SVGElement>('[data-flow-edge],g.node[data-id],g.rough-node[data-id]')
  drag = undefined
  if (target?.dataset.flowEdge) emit('link', Number(target.dataset.flowEdge))
  else if (target?.dataset.id) emit('node', target.dataset.id)
}
function paint() {
  if (!elements) return
  // Reassigning even the same value invalidates SVG styles in the browser.
  const { nodes, links, defaultMark = '' } = props
  const mark = (el: SVGElement, value: string = defaultMark) => {
    if (el.dataset.mark !== value) el.dataset.mark = value
  }
  for (const [id, el] of elements.nodes) mark(el, nodes?.get(id))
  for (const [i, group] of elements.links) for (const el of group) mark(el, links?.get(i))
}
function reset() {
  fit(!!props.branches)
  if (props.current) requestAnimationFrame(() => focusNode(props.current))
}
function index() {
  if (!paper.value) return
  if (!props.graph) {
    if (viewMode !== 'manual') reset()
    return
  }
  elements = flowElements(paper.value, props.graph)
  if (!elements.complete) emit('mismatch')
  for (const [i, group] of elements.links) for (const el of group) el.dataset.flowEdge = String(i)
  paint()
  reset()
}
const resize = new ResizeObserver(reset)
onMounted(() => { index(); resize.observe(stage.value!) })
onBeforeUnmount(() => resize.disconnect())
watch(() => props.image, index, { flush: 'post' })
watch([() => props.nodes, () => props.links], paint)
watch(() => props.current, id => focusNode(id), { flush: 'post' })
</script>

<template>
  <div class="canvas" :class="{ compact }">
    <div ref="stage" class="stage" @wheel.prevent="wheel" @pointerdown.prevent="down" @pointermove="move"
      @pointerup="up" @pointercancel="drag = undefined" @click.prevent>
      <div ref="paper" class="paper" :style="style" v-html="markup"></div>
    </div>
    <div class="tools">
      <button type="button" aria-label="缩小图表" title="缩小" @click="scale(.8)"><Minus :size="15" /></button>
      <button type="button" aria-label="恢复原始大小" title="原始大小" @click="scale(1 / zoom)">{{ Math.round(zoom * 100) }}%</button>
      <button type="button" aria-label="放大图表" title="放大" @click="scale(1.25)"><Plus :size="15" /></button>
      <button type="button" aria-label="查看全图" title="查看全图" @click="fit()"><Scan :size="15" /></button>
    </div>
  </div>
</template>

<style scoped>
.canvas, .stage { position: relative; overflow: hidden; min-width: 0; min-height: 0; }
.stage { position: absolute; inset: 0; cursor: grab; user-select: none; touch-action: none;
  background: radial-gradient(circle, #dfe4ef 1px, transparent 1px) 0 0 / 18px 18px, #f7f9fd; }
.stage:active { cursor: grabbing; }
.paper { transform-origin: 0 0; }
.paper :deep(svg) { display: block; width: 100%; height: 100%; overflow: visible; }
.compact { display: flex; flex-direction: column; }
.compact .stage { position: relative; flex: 1; }
.compact .tools { position: static; transform: none; align-self: center; background: transparent; border: none; padding: 1px; box-shadow: none; }
.compact .paper :deep(:is([data-mark="added"], [data-mark="changed"], [data-mark="removed"]) > :is(rect,path,polygon,circle,ellipse):not(.marker)) {
  vector-effect: non-scaling-stroke;
}
.paper :deep([data-located][data-mark]:not([data-mark=""])) { filter: drop-shadow(0 0 3px #5750e8ad); }
.paper :deep(g.edge[data-located][data-mark]:not([data-mark=""]) > path:not(.marker)) { stroke-width: 4px !important; }
.paper :deep([data-mark="current"]) { --accent: #5345ee; filter: drop-shadow(0 2px 5px #6356e860); }
.paper :deep([data-mark="removed"]) { --accent: #e11d48; }
.paper :deep([data-mark="changed"]) { --accent: #ea7b0b; }
.paper :deep([data-mark="added"]), .paper :deep([data-mark="done"]) { --accent: #059669; }
.paper :deep([data-mark="option"]) { --accent: #467ddc; cursor: pointer; }
.paper :deep([data-mark="option"]:hover) { --accent: #2145c6; filter: drop-shadow(0 2px 4px #5862ce59); }
.paper :deep([data-mark="muted"]) { opacity: .48; }
.paper :deep([data-mark]:not([data-mark=""], [data-mark="muted"]) > :is(rect,path,polygon,circle,ellipse)) {
  stroke: var(--accent) !important; stroke-width: 2.6px !important;
}
.paper :deep(g.edge[data-mark]:not([data-mark=""], [data-mark="muted"]) > .marker) { fill: var(--accent) !important; }
.paper :deep([data-mark="current"] > :is(rect,path,polygon,circle,ellipse)) { stroke-width: 4px !important; }
.paper :deep(g.edgeLabel[data-mark] > rect) { stroke-width: 1px !important; }
.tools { position: absolute; left: 50%; transform: translateX(-50%); bottom: 14px; display: flex; padding: 3px;
  background: var(--surface); box-shadow: 0 3px 12px #1e2d5114; border: var(--line-strong); border-radius: 10px; }
.tools button { display: grid; place-items: center; min-width: 30px; height: 28px; border: none; border-radius: 7px;
  background: transparent; color: var(--text-secondary); cursor: pointer; font: 500 12px var(--font-sans); }
.tools button:hover { color: var(--primary-strong); background: var(--surface-hover); }
</style>
