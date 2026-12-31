<script setup lang="ts">
import { computed, onBeforeUnmount, shallowReactive, shallowRef, watch } from 'vue'
import { canPrepare } from '../utils/editorInteraction'
import { type NodeSizing, renderKey, renderMermaidDiagram } from '../composables/useMermaidRenderer'
import type { MermaidTheme, PngPadding, PngScale } from '../types/diagram'
import type { DiagramLayout } from '../utils/applyDiagramLayout'
import type { MermaidBlock } from '../utils/extractMermaidBlocks'
import { createRasterBlob, createPngBlob, getSvgDimensions, pngPlan } from '../utils/exportDiagram'

const props = defineProps<{
  diagrams: MermaidBlock[]
  theme: MermaidTheme
  layout: DiagramLayout
  nodeSizing: NodeSizing
  backgroundColor: string
  activeDiagramIndex: number
  isExporting: boolean
}>()

const emit = defineEmits<{
  'update:activeDiagramIndex': [value: number, failure?: string]
}>()

// One isolated image per distinct diagram. Mermaid may emit unprefixed
// participant IDs, which would collide across inline SVGs in the same document.
type Thumbnail = { url: string; svg?: string; failure?: string }
const thumbnails = shallowReactive(new Map<string, Thumbnail>())
const keys = computed<string[]>((previous) => {
  const { diagrams, theme, layout, nodeSizing } = props
  const next = diagrams.map(diagram => renderKey(diagram.code, theme, layout, nodeSizing))
  return previous?.length === next.length && next.every((key, i) => key === previous[i]) ? previous : next
})

// loading="lazy" only defers decoding an existing image. For long documents
// defer creating the SVG itself until its card is near the scroll window.
const list = shallowRef<HTMLOListElement>()
// A source edit or a document switch can select a thumbnail outside the
// scrolled list. Reveal it without taking the caret away from the editor.
watch([list, () => props.activeDiagramIndex], ([element, index]) => {
  const panel = element?.parentElement
  const item = element?.children[index]
  if (!panel || !item) return
  const bounds = panel.getBoundingClientRect()
  const card = item.getBoundingClientRect()
  const top = bounds.top + (element.previousElementSibling?.clientHeight ?? 0) + 6
  if (card.top < top) panel.scrollTop += card.top - top
  else if (card.bottom > bounds.bottom - 6) panel.scrollTop += card.bottom - bounds.bottom + 6
}, { flush: 'post' })
const nearby = shallowRef<number[]>([])
const eagerLimit = 8
watch([list, () => props.diagrams.length], ([element, count], _, cleanup) => {
  if (!element || count <= eagerLimit) return
  const visible = new Set<number>()
  const observer = new IntersectionObserver(entries => {
    if (!element.isConnected) return
    for (const { target, isIntersecting } of entries) {
      const index = Number(target.getAttribute('data-index'))
      if (isIntersecting) visible.add(index)
      else visible.delete(index)
    }
    nearby.value = [...visible]
  }, { root: element.parentElement, rootMargin: '256px 0px' })
  for (const item of element.children) observer.observe(item)
  cleanup(() => observer.disconnect())
}, { flush: 'post' })

function releaseUnused(keep: Set<string>) {
  for (const [key, { url }] of thumbnails) {
    if (url && keep.has(key)) continue
    if (url) URL.revokeObjectURL(url)
    thumbnails.delete(key)
  }
}
onBeforeUnmount(() => {
  clearTimeout(pending)
  pending = undefined
  releaseUnused(new Set())
})

watch([keys, nearby], ([next, visible], [previous], cleanup) => {
  const controller = new AbortController()
  const { signal } = controller
  const { diagrams, theme, layout, nodeSizing } = props
  const indices = next.length <= eagerLimit ? [...next.keys()] : visible.filter(i => i < next.length)
  releaseUnused(new Set(indices.map(i => next[i])))
  const render = async () => {
    for (const index of indices) {
      if (signal.aborted) return
      const key = next[index]
      if (thumbnails.has(key)) continue
      try {
        const result = await renderMermaidDiagram(diagrams[index].code, theme, layout, nodeSizing, {
          priority: 'thumbnail', signal,
        })
        if (signal.aborted) return
        thumbnails.set(key, { url: URL.createObjectURL(createRasterBlob(result.svg, result.dimensions)), svg: result.svg })
      } catch (error) {
        if (!signal.aborted) thumbnails.set(key, { url: '', failure: String(error).slice(0, 1200) })
      }
    }
  }
  const timer = previous && previous !== next ? window.setTimeout(render, 120) : undefined
  cleanup(() => {
    controller.abort()
    window.clearTimeout(timer)
  })
  if (timer === undefined) void render()
}, { immediate: true })

// Only share an exact, fully loaded SVG. A fold change or a scrolled-out
// thumbnail must use the normal export path. Key images by URL so a delayed
// export never reads a different document through a recycled <img>.
function imageFor(index: number, svg: string) {
  const item = thumbnails.get(keys.value[index])
  if (item?.svg !== svg) return
  const img = list.value?.children[index]?.querySelector('img')
  return img?.complete && img.naturalWidth && img.currentSrc === item.url ? img : undefined
}

// A brief press and a deliberate pause over ZIP share the normal PNG cache.
// Keep just one bitmap in flight, and stop as soon as the user moves on.
let pending: number | undefined
function prepareZip(scale: PngScale, padding: PngPadding, intent?: 'dwell' | 'press') {
  clearTimeout(pending)
  pending = undefined
  if (!intent || !canPrepare() || !HTMLCanvasElement.prototype.toBlob) return
  const sources = keys.value, color = props.backgroundColor
  const count = intent === 'press' ? 4 : 8
  const token = window.setTimeout(async () => {
    let remaining = count * 2_000_000
    for (let index = 0; index < Math.min(count, sources.length); index++) {
      if (pending !== token || !canPrepare() || props.isExporting || keys.value !== sources || props.backgroundColor !== color) return
      const svg = thumbnails.get(sources[index])?.svg
      if (!svg || svg.length > 256_000) return
      const image = imageFor(index, svg)
      if (!image) return
      try {
        const plan = pngPlan(getSvgDimensions(svg), scale, padding)
        const pixels = plan.width * plan.height
        if (pixels > 8_000_000 || pixels > remaining) return
        remaining -= pixels
        await createPngBlob(svg, plan.ratio, color, plan.padding, image)
      } catch { return } // Only report errors during export.
    }
  }, intent === 'press' ? 16 : 140)
  pending = token
}
defineExpose({ imageFor, prepareZip })

function diagramLabel(diagram: MermaidBlock, index: number): string {
  const title = diagram.title?.trim()
  return title ? `选择第 ${index + 1} 张图：${title}` : `选择第 ${index + 1} 张图`
}
</script>

<template>
  <aside class="thumbnail-list" aria-label="图表缩略图">
    <header>图表<span>{{ activeDiagramIndex + 1 }} / {{ diagrams.length }}</span></header>
    <ol ref="list">
      <li v-for="(diagram, index) in diagrams" :key="index" :data-index="index">
        <button
          class="thumbnail-card"
          :class="{ 'is-active': index === activeDiagramIndex }"
          type="button"
          :disabled="isExporting"
          :aria-label="diagramLabel(diagram, index)"
          :aria-current="index === activeDiagramIndex ? 'true' : undefined"
          @click="emit('update:activeDiagramIndex', index, thumbnails.get(keys[index])?.failure)"
        >
          <span
            class="thumbnail-preview"
            :class="{ 'is-transparent': backgroundColor === 'transparent' }"
            :style="backgroundColor === 'transparent' ? undefined : { backgroundColor }"
          >
            <img
              v-if="thumbnails.get(keys[index])?.url"
              :key="thumbnails.get(keys[index])?.url"
              class="thumbnail-svg"
              :src="thumbnails.get(keys[index])?.url"
              :loading="index < 5 ? 'eager' : 'lazy'"
              alt=""
              draggable="false"
            />
            <span v-else-if="thumbnails.has(keys[index])" class="thumbnail-status">
              渲染失败 · 定位
            </span>
            <span v-else class="thumbnail-status">
              正在渲染…
            </span>
          </span>
          <span v-if="diagram.title?.trim()" class="thumbnail-title">
            {{ diagram.title?.trim() }}
          </span>
        </button>
      </li>
    </ol>
  </aside>
</template>

<style scoped>
.thumbnail-list { overflow-y: auto; }
header {
  position: sticky; top: 0; z-index: 1; background: white; display: flex; justify-content: space-between;
  align-items: center; height: 48px; padding: 0 12px; border-bottom: var(--line); font-size: 13px;
  font-weight: 600;
}
header span { font-size: 12px; font-variant-numeric: tabular-nums; color: var(--text-muted); }
ol { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; list-style: none; margin: 0; padding: 8px; }

.thumbnail-card {
  display: block; width: 100%; padding: 5px; overflow: hidden; color: var(--text-primary);
  text-align: left; border: var(--line); border-radius: 10px; background: var(--surface-soft);
  cursor: pointer; transition: border-color 150ms ease, box-shadow 150ms ease, background 150ms ease;
}
.thumbnail-card:hover:not(:disabled) { border-color: #cbc9f3; background: #faf9ff; }
.thumbnail-card.is-active {
  border-color: var(--primary); background: #eff0ff; color: var(--primary-strong);
  box-shadow: 0 0 0 2px rgb(100 100 232 / 12%);
}
.thumbnail-card:disabled { cursor: wait; opacity: 0.72; }

.thumbnail-preview {
  display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; width: 100%;
  height: 100px; overflow: hidden; border: var(--line); border-radius: 6px; background-color: white;
}
.thumbnail-preview.is-transparent { --grid-color: #e6e7ec; --grid-size: 10px; }
.thumbnail-svg {
  display: block; min-width: 0; min-height: 0; width: 100%; height: 100%; padding: 4px;
  object-fit: contain;
}
.thumbnail-status { color: var(--text-muted); font-size: 11px; }
.thumbnail-title {
  display: -webkit-box; margin: 6px 3px 1px; overflow: hidden; font-size: 11px; font-weight: 650;
  line-height: 1.35; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow-wrap: anywhere;
}
</style>
