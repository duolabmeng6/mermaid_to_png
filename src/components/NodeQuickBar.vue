<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { ArrowUpRight, Link2, CornerDownRight, Diamond, GitBranch, Waypoints, Plus, Shapes, Palette, SlidersHorizontal, Ellipsis } from '@lucide/vue'
import { toolbarGap } from '../utils/toolbarGap'
import type { decisionTools } from '../utils/flowReview'

const props = defineProps<{ anchor: SVGElement; association?: string; multiple: boolean; mindmap: boolean; shape?: string; tools?: ReturnType<typeof decisionTools> }>()
defineEmits<{ link: []; menu: [event: MouseEvent, shapes: boolean]; child: []; decision: []; pair: []; follow: [id: string]; named: [label: string]; convert: []; branch: []; connect: [event: PointerEvent]; mode: []; colors: []; appearance: []; dismiss: [] }>()
const bar = ref<HTMLElement>()
// Selecting another node doesn't change the SVG. Invalidate on a new
// rendering or a moved/resized viewport, and always measure the minimap.
let obstacles: { svg: SVGSVGElement; frame: string; bounds: Map<Element, DOMRect> } | undefined
watchEffect(cleanup => {
  const element = bar.value
  const stage = element?.parentElement
  const anchor = props.anchor
  if (!element || !stage) return
  function place() {
    if (!element || !stage) return
    const box = anchor.getBoundingClientRect()
    const view = stage.getBoundingClientRect()
    // Keep the entire placement pass in one coordinate system. Reading
    // clientLeft/Top inside each node × candidate pair forces layout checks.
    const { clientWidth: w, clientHeight: h, clientLeft, clientTop } = stage
    const originX = view.left + clientLeft, originY = view.top + clientTop
    const x = box.left - originX, y = box.top - originY
    const hidden = !box.width || x + box.width <= 0 || x >= w || y + box.height <= 0 || y >= h
    element.style.visibility = hidden ? 'hidden' : 'visible'
    if (hidden) return
    element.classList.toggle('compact', Math.max(y, h - y - box.height) < 52 || w < 480)
    const { offsetWidth: width, offsetHeight: height } = element
    const clamp = (left: number) => Math.max(4, Math.min(left, w - width - 4))
    const left = clamp(x + (box.width - width) / 2)
    const center = Math.max(4, Math.min(y + (box.height - height) / 2, h - height - 4))
    // Near the bottom edge there can be just enough room beside the
    // incoming arrow, but not beside the full width of the selected node.
    const mid = x + box.width / 2
    const sides = [clamp(mid + 28), clamp(mid - width - 28), x - width - 10, x + box.width + 10]
    const candidates = [
      { left, top: y - height - 10 }, { left, top: y + box.height + 10 },
      { left: x - width - 10, top: center }, { left: x + box.width + 10, top: center },
      ...sides.flatMap(left => [{ left, top: y - height - 10 }, { left, top: y + box.height + 10 }]),
      { left, top: y - height * 2 - 16 }, { left, top: y + box.height + height + 16 },
    ].filter(pos => pos.left >= 4 && pos.top >= 4 && pos.left + width <= w - 4 && pos.top + height <= h - 4)
    if (!candidates.length) {
      // At high zoom the selected shape can fill the entire viewport.
      candidates.push({ left, top: y > h - y - box.height ? 4 : Math.max(4, h - height - 4) })
    }
    const spots = candidates.map(pos => ({ ...pos, x: originX + pos.left, y: originY + pos.top, covered: 0, wires: 0 }))
    function avoid(box: DOMRect, node: Element) {
      if (node === anchor) return
      for (const spot of spots) {
        const dx = Math.min(spot.x + width, box.right) - Math.max(spot.x, box.left)
        const dy = Math.min(spot.y + height, box.bottom) - Math.max(spot.y, box.top)
        // A straight wire can have a zero-width or zero-height bounding box.
        if (node.localName === 'path') {
          if (dx >= 0 && dy >= 0) spot.wires++
        } else if (dx > 0 && dy > 0) spot.covered += dx * dy
      }
    }
    const svg = anchor.ownerSVGElement
    const map = stage.parentElement?.querySelector('.map')
    const mapRect = map?.getBoundingClientRect()
    if (svg) {
      const rect = svg.getBoundingClientRect()
      const frame = [rect.x, rect.y, rect.width, rect.height].join()
      if (svg !== obstacles?.svg || frame !== obstacles.frame) {
        const bounds = new Map<Element, DOMRect>()
        svg.querySelectorAll('g.is-node-editable, g.edgeLabel, path.edge-hit-area')
          .forEach(node => bounds.set(node, node.getBoundingClientRect()))
        obstacles = { svg, frame, bounds }
      }
      obstacles.bounds.forEach(avoid)
      if (map && mapRect) avoid(mapRect, map)
    }
    const best = spots.reduce((a, b) => b.covered < a.covered || (a.covered === b.covered && b.wires < a.wires) ? b : a)
    if (best.covered && obstacles?.svg === svg) {
      const bounds = mapRect ? [mapRect] : []
      obstacles.bounds.forEach((rect, node) => { if (node.localName !== 'path') bounds.push(rect) })
      const gap = toolbarGap(box, { left: originX, top: originY, right: originX + w, bottom: originY + h },
        width, height, spots.map(spot => spot.x), bounds)
      if (gap) {
        best.left = gap.x - originX
        best.top = gap.y - originY
      }
    }
    element.style.left = stage.scrollLeft + best.left + 'px'
    element.style.top = stage.scrollTop + best.top + 'px'
  }
  const observer = new ResizeObserver(place)
  observer.observe(stage)
  observer.observe(element)
  observer.observe(anchor.ownerSVGElement ?? anchor)
  stage.addEventListener('scroll', place, { passive: true })
  place()
  cleanup(() => {
    observer.disconnect()
    stage.removeEventListener('scroll', place)
  })
}, { flush: 'post' })
</script>

<template>
  <div ref="bar" class="node-quick" role="group" aria-keyshortcuts="Alt+F10" aria-label="节点快捷操作"
    @pointerdown.stop @dblclick.stop @click.stop @keydown.stop @keydown.esc.prevent="$emit('dismiss')">
    <button v-if="!multiple && !mindmap" type="button" :disabled="!shape" @click="$emit('menu', $event, true)" title="形状"><Shapes />形状</button>
    <button v-if="!mindmap" type="button" aria-label="修改选中节点颜色" @click="$emit('colors')" title="颜色"><Palette />颜色</button>
    <button v-if="!mindmap" type="button" @click="$emit('appearance')" title="外观"><SlidersHorizontal />外观</button>
    <button v-if="!multiple && shape !== 'diamond'" type="button" class="add-child"  title="添加子节点 (Tab)" @click="$emit('child')"><Plus />{{ mindmap ? '添加分支' : '下一步' }}</button>
    <template v-if="!multiple && !mindmap">
      <template v-if="tools">
        <button v-if="tools.pair" type="button" title="一键生成是和否两条分支，双击可改名" @click="$emit('pair')"><GitBranch />生成是/否</button>
        <template v-for="{ label, target } in tools.shortcuts" :key="label">
          <button v-if="target" type="button" :class="label === '通过' ? 'yes' : 'no'"
            :title="'选中「' + target.name + '」，双击节点可改名'" @click="$emit('follow', target.id)">
            <CornerDownRight />去「{{ target.condition }}」分支
          </button>
          <button v-else type="button" :class="label === '通过' ? 'yes' : 'no'"
            :title="'添加' + label + '分支，输入' + label + '后做什么'" @click="$emit('named', label)"><Plus />{{ label }}分支</button>
        </template>
      </template>
      <button v-else type="button" @click="$emit('decision')" title="添加判断"><Diamond />添加判断</button>
      <button v-if="shape && shape !== 'diamond'" type="button" title="将当前节点转换为判断" @click="$emit('convert')"><Diamond />转为判断</button>
      <button v-if="shape === 'diamond'" type="button" title="从当前节点引出新分支" @click="$emit('branch')"><GitBranch />自定义分支</button>
      <button type="button" class="port" title="点击后选择目标节点，或直接拖动连接" aria-label="拖动连接节点"
        @pointerdown.left.prevent="$emit('connect', $event)" @click="!$event.detail && $emit('mode')"><Waypoints />连接到…</button>
    </template>
    <button v-if="!multiple && association" type="button" class="open-page" aria-label="打开子流程"
      :title="'打开「'+association+'」'" @click="$emit('link')"><ArrowUpRight/>子流程</button>
    <button v-else-if="!multiple" type="button" class="subflow" :aria-label="association === '' ? '修复关联' : '子流程与关联文档'"
      :title="association === '' ? '目标已移除或变化，点击修复关联' : '新建子流程或关联已有文档'" @click="$emit('link')">
      <Link2 />{{ association === '' ? '修复关联' : '子流程' }}
    </button>
    <button type="button" title="更多" aria-label="更多" @click="$emit('menu', $event, false)"><Ellipsis /></button>
  </div>
</template>

<style scoped>
.node-quick { visibility:hidden; position:absolute; z-index:4; display:flex; padding:3px; border:1px solid #dae0f0; border-radius:11px; box-shadow:0 4px 16px #19285024; background:white; white-space:nowrap }
button { display:flex; align-items:center; gap:3px; border:none; background:transparent; border-radius:7px; color:#475575; padding:5px 5px; font-size:12px; line-height:16px; font-weight:500; cursor:pointer }
.node-quick { max-width:calc(100% - 8px); flex-wrap:wrap; width:max-content }
.node-quick button:is([title="形状"],[title="颜色"],[title="外观"]) { font-size:0; gap:0; padding-inline:7px }
.compact button:not(.subflow, .open-page) { font-size:0; gap:0; padding:5px 7px }
.yes { color:#047857; background:#ecfdf5 }
.no { color:#be123c; background:#fff1f2 }
.port { cursor:crosshair; background:#e5f5ff; color:#15689c; touch-action:none }
.open-page, .add-child { color:var(--primary-strong); background:#f3f4ff }
button:hover,button:focus-visible { background:#eef0ff; color:#5046e5 }
button:disabled { opacity:.45; cursor:default }
svg { width:15px; height:15px }
</style>
