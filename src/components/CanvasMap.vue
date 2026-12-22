<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { Map } from '@lucide/vue'

const props = defineProps<{ stage: HTMLElement | null; diagram: HTMLElement | null; svg: string }>()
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
    const percent = (n: number, size: number) => 100 * n / Math.max(1, size) + '%'
    frame.value = {
      left: percent(view.left - box.left, box.width), top: percent(view.top - box.top, box.height),
      width: percent(stage.clientWidth, box.width), height: percent(stage.clientHeight, box.height),
    }
  }
  const observer = new ResizeObserver(measure)
  observer.observe(stage)
  observer.observe(diagram)
  if (visible) stage.addEventListener('scroll', measure)
  measure()
  cleanup(() => { observer.disconnect(); stage.removeEventListener('scroll', measure) })
}, { flush: 'post' })
watchEffect(cleanup => {
  if (!open.value || !overflow.value) return
  const url = URL.createObjectURL(new Blob([props.svg], { type: 'image/svg+xml' }))
  image.value = url
  cleanup(() => URL.revokeObjectURL(url))
})
function locate(event: MouseEvent) {
  const { stage, diagram } = props
  if (!stage || !diagram) return
  const map = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const view = stage.getBoundingClientRect()
  const box = diagram.getBoundingClientRect()
  const x = event.detail ? (event.clientX - map.left) / map.width : .5
  const y = event.detail ? (event.clientY - map.top) / map.height : .5
  stage.scrollBy(box.left + x * box.width - view.left - view.width / 2,
    box.top + y * box.height - view.top - view.height / 2)
}
</script>

<template>
  <div class="map" v-if="overflow">
    <button v-if="open" type="button" class="overview" aria-label="点击小地图定位" @click="locate">
      <img :src="image" alt="" draggable="false" /><span :style="frame" />
    </button>
    <button type="button" :aria-expanded="open" @click="open = !open"><Map :size="14" />小地图</button>
  </div>
</template>

<style scoped>
.map { position:absolute; right:22px; bottom:20px; display:grid; justify-items:end; gap:5px; z-index:3 }
button { background:white; color:#454782; border:1px solid #ced6ed; border-radius:9px; box-shadow:0 2px 9px #25325119; padding:6px 10px; cursor:pointer; display:flex; gap:5px; align-items:center; font-size:12px }
.overview { position:relative; padding:0; overflow:hidden; cursor:crosshair }
img { display:block; max-width:176px; max-height:132px }
span { position:absolute; border:2px solid #514cde; background:#514cde21; box-sizing:border-box }
</style>
