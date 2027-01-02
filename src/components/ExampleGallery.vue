<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { LayoutGrid, Search, X } from '@lucide/vue'
import { SourceDialog } from './studioDialogs'
import StudioSelect from './StudioSelect.vue'
import { chineseExamples } from '../data/chineseExamples'
import { gallery, initialPreviews } from '../data/gallery'
import type { DiagramExample } from '../types/diagram'

export type GalleryView = { group: string; query: string; kind: string; id: string; scroll: number }
const { creating, resume } = defineProps<{ creating?: boolean; resume?: GalleryView }>()
const emit = defineEmits<{ close: []; choose: [sample: DiagramExample, view: GalleryView] }>()
const dialog = ref<HTMLDialogElement>()
const samples = ref<HTMLElement>()
const group = ref(resume?.group ?? '全部')
const query = ref(resume?.query ?? '')
const kind = ref(resume?.kind ?? '')
watch([group, kind, query], () => { if (samples.value) samples.value.scrollTop = 0 })
const kinds = [...new Set(chineseExamples.map(item => item.kind))]
const kindsMenu = [
  { value: '', label: '全部 ' + kinds.length + ' 种图表' },
  ...kinds.map(value => ({ value, label: value + ' · ' + chineseExamples.filter(item => item.kind === value).length })),
]
const byId = new Map(chineseExamples.map(item => [item.id, item]))
function selectGroup(name: string) {
  group.value = name
  kind.value = ''
}
const recentKey = 'mermaid-image-studio:recent-templates'
function readRecent(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]')
    if (Array.isArray(ids)) return [...new Set(ids.filter(id => gallery.some(item => item.id === id)))].slice(0, 8)
  } catch { /* Browsing templates works without storage. */ }
  return []
}
const recent = readRecent()
const groups = ['全部', '中文案例', ...new Set(gallery.map(item => item.group))]
const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, '')
const searchTerms = computed(() => gallery.map(item => {
  const live = byId.get(item.id)
  return [item.name, item.id, item.code, live?.kind, live?.title, live?.category].map(text => normalize(text ?? ''))
}))
const matches = computed(() => {
  const term = normalize(query.value)
  return term ? gallery.filter((_, i) => searchTerms.value[i].some(text => text.includes(term))) : gallery
})
const sections = computed(() => groups.map(name => ({
  name,
  items: name === '最近使用' ? recent.flatMap(id => matches.value.filter(item => item.id === id)) : matches.value.filter(item => name === '全部' || (name === '中文案例' ? byId.has(item.id) : item.group === name)),
})))
if (recent.length) groups.splice(1, 0, '最近使用')
const filtered = computed(() => {
  const items = sections.value.find(section => section.name === group.value)?.items ?? []
  return kind.value ? items.filter(item => byId.get(item.id)?.kind === kind.value) : items
})
// Generated from the real diagrams by scripts/generate-examples.mjs.
// Online builds load large thumbnails on scroll. The offline build embeds all images.
const images = import.meta.glob<string>('../assets/examples/*.webp', {
  eager: true, import: 'default', query: '?url',
})
// Native lazy loading looks well beyond this short scroll pane. Limit
// requests to nearby rows without delaying the embedded offline previews.
let nearby: IntersectionObserver | undefined
const vThumbnail = {
  mounted(img: HTMLImageElement, { value }: { value: string }) {
    if (img.loading === 'eager' || value.startsWith('data:')) {
      img.src = value
      return
    }
    img.dataset.src = value
    nearby ??= new IntersectionObserver((entries, observer) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || !(target instanceof HTMLImageElement)) continue
        target.src = target.dataset.src!
        observer.unobserve(target)
      }
    }, { root: img.closest('.samples'), rootMargin: '660px 0px' })
    nearby.observe(img)
  },
  unmounted(img: HTMLImageElement) { nearby?.unobserve(img) },
}
onMounted(() => {
  if (!creating) (window.requestIdleCallback || requestAnimationFrame)(SourceDialog.prepare)
  if (!resume || !samples.value) return
  samples.value.scrollTop = resume.scroll
  const card = samples.value.querySelector<HTMLButtonElement>('[aria-current="true"]')
  card?.focus({ preventScroll: true })
  card?.scrollIntoView({ block: 'nearest' })
})

function choose(item: DiagramExample) {
  try {
    localStorage.setItem(recentKey, JSON.stringify([item.id, ...readRecent().filter(id => id !== item.id)].slice(0, 8)))
  } catch { /* Optional local preference. */ }
  // A closed dialog has no scroll box, so read the position before close().
  const scroll = samples.value?.scrollTop ?? 0
  dialog.value?.close()
  emit('choose', item, { group: group.value, query: query.value, kind: kind.value, id: item.id, scroll })
}
</script>

<template>
  <dialog v-modal class="tool-dialog" ref="dialog" aria-labelledby="gallery-heading" @close="emit('close')">
    <header>
      <LayoutGrid :size="20" /><h2 id="gallery-heading">快速示例</h2>
      <small role="status">{{ group === '全部' && !query ? '' : filtered.length + ' / ' }}{{ gallery.length }} 个示例</small>
      <div v-if="group === '中文案例'" class="kind"><StudioSelect v-model="kind" :options="kindsMenu" label="案例图表类型" /></div>
      <label><Search :size="16"/><input v-model="query" type="search" aria-label="搜索示例" placeholder="搜索图表或语法" autofocus /></label>
      <button class="dialog-close" aria-label="关闭示例库" type="button" @click="dialog?.close()"><X :size="19" /></button>
    </header>
    <nav aria-label="示例分类">
      <button v-for="{ name, items } in sections" :key="name" :aria-label="name" type="button" :aria-pressed="group === name" @click="selectGroup(name)">{{ name }}<span>{{ items.length }}</span></button>
    </nav>
    <div class="samples" ref="samples">
      <button v-for="(item, index) in filtered" :key="item.id" type="button" :aria-label="item.name"
        :aria-current="item.id === resume?.id ? 'true' : undefined" :title="byId.get(item.id)?.title" @click="choose(item)">
        <img :loading="index < initialPreviews ? 'eager' : 'lazy'" v-thumbnail="images['../assets/examples/' + item.id + '.webp']" alt="">
        <strong>{{ item.name }}<small>{{ byId.get(item.id)?.kind || item.group }}</small></strong>
      </button>
      <p v-if="!filtered.length">没有匹配的示例。<button type="button" @click="selectGroup('全部'); query = ''">查看全部</button></p>
    </div>
    <footer>{{ creating ? '选择模板后返回新建文档，确认创建后才会保存。' : '选择示例即可试改源码，原稿会保留。' }}<span v-if="group === '中文案例'"> 可搜索官方英文名。用例图采用流程图表示，YAML 案例转为 JSON。</span></footer>
  </dialog>
</template>

<style scoped>
dialog { width: min(1020px, 92vw); }
nav, label, strong, button:where(:not(.dialog-close)) { display: flex; align-items: center; gap: 9px; }
.kind { width: 180px; margin-left: 12px; }
label { margin-left: auto; border: var(--line); padding: 8px 12px; border-radius: 9px; color: var(--text-muted); }
label:focus-within { border-color: var(--primary); }
input { border: none; outline: none; font: inherit; }
button:where(:not(.dialog-close)) { background: transparent; font: 550 13px var(--font-sans); border: none; color: var(--text-secondary); padding: 8px 12px; border-radius: 8px; }
nav button:hover, button[aria-pressed=true] { color: var(--primary-strong); background: #eeefff; }
nav button { gap: 5px; padding-inline: 9px; }
nav span { font-size: 11px; opacity: .8; font-variant-numeric: tabular-nums; }
nav { padding: 0 24px 14px; gap: 4px; flex-wrap: wrap; }
.samples { height: min(520px, 60dvh); padding: 18px 22px; background: var(--surface-soft); display: grid; grid-template-columns: repeat(auto-fill,minmax(210px,1fr)); align-content: start; gap: 14px; overflow: auto; }
.samples > button { display: block; min-width: 0; background: white; border-radius: 12px; padding: 0; border: var(--line); }
.samples > button[aria-current] { border-color: var(--primary); box-shadow: 0 0 0 2px var(--primary); color: var(--primary-strong); }
.samples > button:hover { border-color: var(--primary); box-shadow: 0 4px 16px #4444ab16; }
img { display: block; width: 100%; height: 144px; object-fit: contain; padding: 14px; }
strong { padding: 11px 12px; text-align: left; min-height: 56px; justify-content: space-between; border-top: var(--line); }
small { flex: none; }
small, footer { color: var(--text-muted); font: 400 12px var(--font-sans); }
footer { padding-block: 12px; justify-content: flex-start; }
p { grid-column: 1/-1; margin: 60px auto; text-align: center; }
p button { margin: 10px auto; color: var(--primary-strong); }
</style>
