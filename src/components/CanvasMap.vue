<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { useCanvasNotice } from '../composables/useCanvasNotice'
import { Map } from '@lucide/vue'
import { createRasterBlob, getSvgDimensions } from '../utils/exportDiagram'

const props = defineProps<{ stage: HTMLElement | null; diagram: HTMLElement | null; svg: string; anchor?: Element }>()
const map = ref<HTMLElement>()
useCanvasNotice(map, () => props.anchor, 'map')
const open = ref(false)
const overflow = ref(false)
const image = ref('')
const frame = ref({})
watchEffect(cleanup => {
  const { stage, diagram } = props
  if (!stage || !diagram) return
  const visible = open.value
  function measure() {
    if (!stage || !diagram) return
    overflow.value = stage.scrollWidth > stage.clientWidth + 1 || stage.scrollHeight > stage.clientHeight + 1
    if (!visible) return
    const box = diagram.getBoundingClientRect()
    const view = stage.getBoundingClientRect()
    const x = view.left + stage.clientLeft - box.left, y = view.top + stage.clientTop - box.top
    const inset = (offset: number, size: number) => Math.max(0, offset / Math.max(1, size) * 100) + '%'
    frame.value = {
      left: inset(x, box.width), top: inset(y, box.height),
      right: inset(box.width - x - stage.clientWidth, box.width),
      bottom: inset(box.height - y - stage.clientHeight, box.height),
    }
  }
  const observer = new ResizeObserver(measure)
  observer.observe(stage)
  observer.observe(diagram)
  if (visible) stage.addEventListener('scroll', measure)
  cleanup(() => { observer.disconnect(); stage.removeEventListener('scroll', measure) })
}, { flush: 'post' })
watchEffect(cleanup => {
  if (!open.value || !overflow.value) return
  const url = URL.createObjectURL(createRasterBlob(props.svg, getSvgDimensions(props.svg)))
  image.value = url
  cleanup(() => URL.revokeObjectURL(url))
})
function locate(event: MouseEvent) {
  const { stage, diagram } = props
  if (!stage || !diagram) return
  const target = event.currentTarget as HTMLElement
  const map = target.getBoundingClientRect()
  const view = stage.getBoundingClientRect()
  const box = diagram.getBoundingClientRect()
  const x = event.detail ? (event.clientX - map.left - target.clientLeft) / target.clientWidth : .5
  const y = event.detail ? (event.clientY - map.top - target.clientTop) / target.clientHeight : .5
  stage.scrollBy(box.left + x * box.width - view.left - stage.clientLeft - stage.clientWidth / 2,
    box.top + y * box.height - view.top - stage.clientTop - stage.clientHeight / 2)
}
</script>

<template>
  <div ref="map" class="map" v-show="overflow">
    <button type="button" :aria-expanded="open" @click="open = !open"><Map :size="14" />小地图</button>
    <button v-if="open" type="button" class="overview" aria-label="点击小地图定位"
      title="点击定位，方向键平移，按回车回到中心" @click="locate">
      <img :src="image" alt="" draggable="false" /><span :style="frame" />
    </button>
  </div>
</template>

<style scoped>
.map { position:absolute; right:22px; bottom:20px; display:grid; justify-items:end; gap:5px; z-index:3 }
button { background:white; color:#454782; border:1px solid #ced6ed; border-radius:9px; box-shadow:0 2px 9px #25325119; padding:6px 10px; cursor:pointer; display:flex; gap:5px; align-items:center; font-size:12px }
.overview { order:-1; position:relative; padding:0; overflow:hidden; cursor:crosshair }
img { display:block; min-width:44px; min-height:44px; max-width:176px; max-height:132px; object-fit:contain }
span { position:absolute; border:2px solid #514cde; background:#514cde21; box-sizing:border-box }
</style>
