<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { Shapes, Palette, SlidersHorizontal, Ellipsis } from '@lucide/vue'

const props = defineProps<{ anchor: SVGElement; multiple: boolean; canShape: boolean }>()
defineEmits<{ menu: [event: MouseEvent, shapes: boolean]; colors: []; appearance: []; dismiss: [] }>()
const bar = ref<HTMLElement>()
watchEffect(cleanup => {
  const element = bar.value
  const stage = element?.parentElement
  const anchor = props.anchor
  if (!element || !stage) return
  function place() {
    if (!element || !stage) return
    const box = anchor.getBoundingClientRect()
    const view = stage.getBoundingClientRect()
    const x = box.left - view.left - stage.clientLeft
    const y = box.top - view.top - stage.clientTop
    const width = element.offsetWidth
    const height = element.offsetHeight
    const top = y >= height + 8 ? y - height - 6 : y + box.height + 6
    const hidden = !box.width || x + box.width <= 0 || x >= stage.clientWidth ||
      y + box.height <= 0 || y >= stage.clientHeight || top + height > stage.clientHeight
    element.style.visibility = hidden ? 'hidden' : 'visible'
    if (hidden) return
    const left = Math.max(4, Math.min(x + (box.width - width) / 2, stage.clientWidth - width - 4))
    element.style.left = stage.scrollLeft + left + 'px'
    element.style.top = stage.scrollTop + top + 'px'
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
    <button v-if="!multiple" type="button" :disabled="!canShape" @click="$emit('menu', $event, true)"><Shapes />形状</button>
    <button type="button" aria-label="修改选中节点颜色" @click="$emit('colors')"><Palette />颜色</button>
    <button type="button" @click="$emit('appearance')"><SlidersHorizontal />外观</button>
    <button type="button" @click="$emit('menu', $event, false)"><Ellipsis />更多</button>
  </div>
</template>

<style scoped>
.node-quick { position:absolute; z-index:4; display:flex; padding:3px; border:1px solid #dae0f0; border-radius:11px; box-shadow:0 4px 16px #19285024; background:white; white-space:nowrap }
button { display:flex; align-items:center; gap:4px; border:none; background:transparent; border-radius:7px; color:#475575; padding:5px 8px; font-size:12px; line-height:16px; font-weight:500; cursor:pointer }
button:hover,button:focus-visible { background:#eef0ff; color:#5046e5 }
button:disabled { opacity:.45; cursor:default }
svg { width:15px; height:15px }
</style>
