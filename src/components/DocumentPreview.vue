<script setup lang="ts">
import { plainDiagram } from '../utils/plainDiagram'
import { computed, nextTick, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, CodeXml, Image, ZoomIn, ZoomOut } from '@lucide/vue'
import { getThemePreset } from '../data/themePresets'
import { flowchartDirection } from '../utils/applyDiagramLayout'
import { scanMermaid } from '../utils/extractMermaidBlocks'
import type { WorkDocument } from '../utils/workDocuments'
import SourceCanvas from './SourceCanvas.vue'

const props = defineProps<{ doc: WorkDocument; modified: string }>()
const source = ref(false)
const index = ref(0)
const enlarged = ref(false)
const ratio = ref(0)
const viewport = ref<HTMLElement>()
const codePane = ref<HTMLElement>()
const draft = computed(() => plainDiagram(props.doc.code))
const content = computed(() => scanMermaid(draft.value?.code ?? props.doc.code))
const blocks = computed(() => content.value.blocks)
const current = computed(() => blocks.value[index.value])

// A newer document can have fewer diagrams. Keep the chosen view and
// put keyboard focus inside the updated preview instead of the export action.
watch(() => props.doc, async () => {
  turn(-index.value)
  await nextTick()
  const pane = source.value ? codePane.value : viewport.value
  pane?.scrollTo(0, 0)
  pane?.focus()
})
function measure(event: Event) {
  const image = event.target
  if (image instanceof HTMLImageElement && image.naturalHeight) ratio.value = image.naturalWidth / image.naturalHeight
}
async function zoom() {
  enlarged.value = !enlarged.value
  await nextTick()
  const el = viewport.value
  if (!el) return
  const dir = flowchartDirection(current.value?.code ?? '', props.doc.settings.layout)
  const x = dir === 'RL' ? 1 : dir === 'LR' || (!dir && ratio.value >= 1) ? 0 : 0.5
  const y = dir === 'BT' ? 1 : dir === 'LR' || dir === 'RL' ? 0.5 : 0
  el.scrollLeft = (el.scrollWidth - el.clientWidth) * x
  el.scrollTop = (el.scrollHeight - el.clientHeight) * y
  el.focus({ preventScroll: true })
}
function turn(delta: number) {
  enlarged.value = false
  ratio.value = 0
  index.value += delta
}
</script>

<template>
  <div class="heading">
    <h4 :title="doc.title">{{ doc.title }}</h4>
    <div role="group" aria-label="查看内容" class="switch">
      <button type="button" :aria-pressed="!source" @click="source = false"><Image :size="15" />图表</button>
      <button type="button" :aria-pressed="source" @click="source = true"><CodeXml :size="15" />源码</button>
    </div>
  </div>
  <p>{{ modified }} · {{ doc.code.length }} 个字符 · {{ getThemePreset(doc.settings.theme).name }} · PNG {{ doc.settings.pngScale }}× · 留白 {{ doc.settings.pngPadding }}px</p>
  <div v-show="!source" class="paper">
    <div ref="viewport" class="viewport" tabindex="0" role="region" aria-label="文档图表预览"
      @load.capture="measure" :style="{ '--ratio': ratio }">
      <SourceCanvas v-if="current" :key="doc.updatedAt + index" class="drawing" :class="{ enlarged }" :code="current.code"
        :settings="doc.settings" :label="doc.title + ' 第 ' + (index + 1) + ' 张图'" empty="暂无图表" />
      <span v-else>{{ doc.code.trim() ? '暂时无法预览，请切换到源码查看。' : '空白文档' }}</span>
    </div>
    <div v-if="current" class="controls">
      <template v-if="blocks.length > 1">
        <button type="button" :disabled="!index" aria-label="上一张图" @click="turn(-1)"><ChevronLeft :size="15" /></button>
        <span aria-live="polite">{{ index + 1 }} / {{ blocks.length }}</span>
        <button type="button" :disabled="index + 1 >= blocks.length" aria-label="下一张图" @click="turn(1)"><ChevronRight :size="15" /></button>
      </template>
      <span v-if="content.open" class="warning">文档中有未闭合的代码块</span>
      <span v-else class="caption">{{ draft ? '文字预览 · 原文未修改' : current.title }}</span>
      <button type="button" :disabled="!ratio" @click="zoom"><component :is="enlarged ? ZoomOut : ZoomIn" :size="15" />{{ enlarged ? '适应窗口' : '放大预览' }}</button>
    </div>
  </div>
  <pre ref="codePane" v-show="source" tabindex="0" aria-label="文档源码">{{ doc.code || '空白文档' }}</pre>
</template>

<style scoped>
.heading, .switch, button, .controls { display: flex; gap: 6px; align-items: center; }
.heading { justify-content: space-between; gap: 12px; }
h4, .caption { margin: 0; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
h4 { font-size: 18px; }
.switch { flex: none; gap: 2px; background: var(--surface-hover); padding: 3px; border-radius: 9px; }
button { padding: 7px 11px; cursor: pointer; border-radius: 7px; color: var(--text-secondary); border: none; background: transparent; font: 600 13px var(--font-sans); }
button:disabled { opacity: .4; cursor: not-allowed; }
button:hover:enabled { color: var(--primary-strong); background: #eeefff; }
button[aria-pressed=true] { color: var(--primary-strong); background: white; box-shadow: 0 1px 4px #28325221; }
p, .controls, .viewport { font-size: 12px; color: var(--text-muted); }
p { margin: 5px 0 14px; }
.paper, pre { height: min(58dvh, 640px); border: var(--line); overflow: hidden; border-radius: 10px; }
.paper { display: flex; flex-direction: column; }
.viewport { min-height: 0; flex: 1; overflow: auto; overscroll-behavior: contain; container-type: size; }
.viewport:focus-visible { outline-offset: -3px; }
.viewport > span { display: grid; place-items: center; height: 100%; }
.viewport .drawing { border: 0; border-radius: 0; }
.viewport .enlarged {
  /* A 2× fit can leave a large chart unreadable. Keep at least its native size. */
  grid-template: minmax(max-content, 1fr) / minmax(max-content, 1fr);
  min-width: max-content;
  min-height: max-content;
  width: clamp(100%, 200cqh * var(--ratio), 200%);
  height: clamp(100%, 200cqw / var(--ratio), 200%);
}
.controls { min-height: 38px; padding: 3px 8px; border-top: var(--line); background: var(--surface-soft); }
.controls button:last-child { margin-left: auto; flex-shrink: 0; }
.warning { color: #974713; }
pre { margin: 0; overflow: auto; padding: 14px; background: var(--surface-soft); font: 13px/1.7 Menlo, Consolas, monospace; }
</style>
