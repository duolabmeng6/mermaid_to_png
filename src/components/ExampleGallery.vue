<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { LayoutGrid, Search, X } from '@lucide/vue'
import { gallery } from '../data/gallery'
import { renderMermaidDiagram } from '../composables/useMermaidRenderer'
import { extractMermaidBlocks } from '../utils/extractMermaidBlocks'
import { createSvgBlob } from '../utils/exportDiagram'
import type { DiagramExample } from '../types/diagram'

const emit = defineEmits<{ close: []; choose: [sample: DiagramExample] }>()
const dialog = ref<HTMLDialogElement>()
const group = ref('全部')
const query = ref('')
const groups = ['全部', ...new Set(gallery.map(item => item.group))]
const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, '')
const filtered = computed(() => gallery.filter(item =>
  (group.value === '全部' || item.group === group.value) &&
  [item.name, item.id, item.code].some(text => normalize(text).includes(normalize(query.value)))))
const previews = ref<Record<string, string>>({})
const controller = new AbortController()
const { signal } = controller

onMounted(async () => {
  dialog.value?.showModal()
  // Prioritize the visible category and let interactive renders jump the queue.
  while (!signal.aborted) {
    const item = filtered.value.find(sample => !(sample.id in previews.value)) ??
      gallery.find(sample => !(sample.id in previews.value))
    if (!item) break
    try {
      const source = extractMermaidBlocks(item.code)[0].code
      const { svg } = await renderMermaidDiagram(source, 'default', 'source', undefined, { signal, priority: 'thumbnail' })
      if (signal.aborted) break
      previews.value[item.id] = URL.createObjectURL(createSvgBlob(svg, '#ffffff'))
    } catch {
      if (!signal.aborted) previews.value[item.id] = ''
    }
  }
})
onBeforeUnmount(() => {
  controller.abort()
  Object.values(previews.value).forEach(url => URL.revokeObjectURL(url))
})
function choose(item: DiagramExample) {
  dialog.value?.close()
  emit('choose', item)
}
</script>

<template>
  <dialog ref="dialog" aria-labelledby="gallery-heading" @close="emit('close')">
    <header>
      <LayoutGrid :size="20" /><h2 id="gallery-heading">快速示例</h2>
      <small>{{ filtered.length }} 个示例</small>
      <label><Search :size="16"/><input v-model="query" type="search" aria-label="搜索示例" placeholder="搜索图表或语法" autofocus /></label>
      <button aria-label="关闭示例库" type="button" @click="dialog?.close()"><X :size="19" /></button>
    </header>
    <nav aria-label="示例分类">
      <button v-for="name in groups" :key="name" type="button" :aria-pressed="group === name" @click="group = name">{{ name }}</button>
    </nav>
    <div :key="group + query" class="samples">
      <button v-for="item in filtered" :key="item.id" type="button" :aria-label="item.name" @click="choose(item)">
        <img v-if="previews[item.id]" :src="previews[item.id]" alt="">
        <span v-else>{{ item.id in previews ? '点击试用' : '绘制中…' }}</span>
        <strong>{{ item.name }}<small>{{ item.group }}</small></strong>
      </button>
      <p v-if="!filtered.length">没有匹配的示例。<button type="button" @click="group = '全部'; query = ''">查看全部</button></p>
    </div>
    <footer>选择示例即可试改源码，原稿会保留。</footer>
  </dialog>
</template>

<style scoped>
dialog { width: min(1020px, 92vw); padding: 0; border: 1px solid var(--border); border-radius: 18px; color: var(--text-primary); box-shadow: 0 24px 80px #18204936; }
dialog::backdrop { background: #151a365e; backdrop-filter: blur(3px); }
header, nav, label, strong, button { display: flex; align-items: center; gap: 9px; }
header { padding: 20px 24px 14px; color: var(--primary-strong); }
h2 { font-size: 18px; color: var(--text-primary); margin: 0; }
label { margin-left: auto; border: 1px solid var(--border); padding: 8px 12px; border-radius: 9px; color: var(--text-muted); }
label:focus-within { border-color: var(--primary); }
input { border: none; outline: none; font: inherit; }
button { background: transparent; font: 550 13px var(--font-sans); border: none; color: var(--text-secondary); cursor: pointer; padding: 8px 12px; border-radius: 8px; }
button:hover, button[aria-pressed=true] { color: var(--primary-strong); background: #eeefff; }
nav { padding: 0 24px 14px; gap: 4px; flex-wrap: wrap; }
.samples { height: min(520px, 60dvh); padding: 18px 22px; background: var(--surface-soft); display: grid; grid-template-columns: repeat(auto-fill,minmax(210px,1fr)); align-content: start; gap: 14px; overflow: auto; }
.samples > button { display: block; min-width: 0; background: white; border-radius: 12px; padding: 0; border: 1px solid var(--border); }
.samples > button:hover { border-color: var(--primary); box-shadow: 0 4px 16px #4444ab16; }
img, span { display: grid; place-items: center; width: 100%; height: 144px; object-fit: contain; padding: 14px; }
strong { padding: 11px 14px; justify-content: space-between; border-top: 1px solid var(--border); }
small, span, footer { color: var(--text-muted); font: 400 12px var(--font-sans); }
footer { padding: 12px 24px; }
p { grid-column: 1/-1; margin: 60px auto; text-align: center; }
p button { margin: 10px auto; color: var(--primary-strong); }
</style>
