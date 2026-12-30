<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { compareFlows, type pairedFlows } from '../utils/flowChanges'
import { renderMermaidDiagram, type RenderedMermaidDiagram } from '../composables/useMermaidRenderer'
import type { DocumentSettings } from '../utils/workDocuments'
import FlowCanvas from './FlowCanvas.vue'
import StudioSelect from './StudioSelect.vue'

const props = defineProps<{
  pairs: ReturnType<typeof pairedFlows>; settings: DocumentSettings; afterSettings?: DocumentSettings
  beforeTitle?: string; afterTitle: string; analysis?: ReturnType<typeof compareFlows>
}>()
const titles = computed(() => ({ before: props.beforeTitle ?? '当前图', after: props.afterTitle }))
const index = ref(0)
const pair = computed(() => props.pairs[index.value] ?? props.pairs[0])
const diff = computed(() => props.analysis ?? compareFlows(pair.value.before, pair.value.after))
const sides = ['before', 'after'] as const
type Side = typeof sides[number]
const panels = new Map<Side, InstanceType<typeof FlowCanvas>>()
function register(side: Side, panel: unknown) {
  if (panel) panels.set(side, panel as InstanceType<typeof FlowCanvas>)
  else panels.delete(side)
}
const images = shallowRef<Partial<Record<typeof sides[number], RenderedMermaidDiagram>>>({})
const error = ref('')
const pointer = ref(-1)
const kinds = { added: '新增', removed: '删除', changed: '修改' }
const partial = computed(() => diff.value.before.graph.partial || diff.value.after.graph.partial)
const categories = [
  { key: 'steps', unit: '步' }, { key: 'connections', unit: '条连线' },
] as const
const picked = computed(() => diff.value.changes[pointer.value])
const show = ref(true)
const nodeMarks = new Map<string, string>()
const linkMarks = new Map<number, string>()

function locate(id: string) {
  for (const canvas of panels.values()) canvas.focusNode(id, true)
}
function selectChange(index: number) {
  pointer.value = index
  const item = picked.value
  if (!item) return
  for (const [key, canvas] of panels) {
    const edge = item[key]
    const missing = item.to && edge === undefined
    canvas.focusChange(missing ? '' : item.id, edge)
    if (missing) canvas.focusNode(item.id, true)
  }
}
function jump(group: typeof categories[number]['key'], kind: keyof typeof kinds) {
  const matches = diff.value.changes.flatMap((item, i) =>
    item.kind === kind && !!item.to === (group === 'connections') ? [i] : [])
  if (matches.length) selectChange(matches[(matches.indexOf(pointer.value) + 1) % matches.length])
}
function move(delta: number) {
  const total = diff.value.changes.length
  selectChange(((pointer.value < 0 && delta < 0 ? 0 : pointer.value) + delta + total) % total)
}
watch(() => props.pairs, () => { index.value = 0 })
watch(pair, async (value, _, cleanup) => {
  const controller = new AbortController()
  const { signal } = controller
  cleanup(() => controller.abort())
  images.value = {}
  pointer.value = -1
  error.value = ''
  try {
    const result = await Promise.all(sides.map(key => {
      const { theme, layout, nodeSizing } = key === 'after' && props.afterSettings ? props.afterSettings : props.settings
      return renderMermaidDiagram(value[key], theme, layout, nodeSizing, { signal })
    }))
    if (!signal.aborted) images.value = { before: result[0], after: result[1] }
  } catch {
    if (!signal.aborted) error.value = '其中一版暂时无法渲染，请对照源码查看变化。'
  }
}, { immediate: true })
</script>

<template>
  <div class="visual" role="region" aria-label="图形差异">
    <div class="legend">
      <StudioSelect v-if="pairs.length > 1" v-model="index" compact label="比较流程图"
        :options="pairs.map((p, i) => ({ label: p.name, value: i }))" style="--choice-width: 154px" />
      <div class="summary">
        <div v-for="group in categories" :key="group.key" class="group">
          <template v-for="(text, key) in kinds" :key="key">
            <button v-if="diff[group.key][key]" type="button" :class="key"
              :aria-pressed="picked?.kind === key && !!picked.to === (group.key === 'connections')"
              :disabled="!images.before || !!error" :title="'点击定位' + text + (group.key === 'steps' ? '步骤' : '连线')"
              @click="jump(group.key, key)">{{ text }} {{ diff[group.key][key] }} {{ group.unit }}</button>
          </template>
          <span v-if="group.key === 'steps' && !partial && !diff.steps.removed && diff.changes.length">原有步骤均保留</span>
        </div>
      </div>
      <label><input v-model="show" type="checkbox">标注变化</label>
    </div>
    <div v-if="error" class="empty">{{ error }}</div>
    <div v-else-if="!images.before" class="empty">正在生成对比图…</div>
    <template v-else>
      <div v-for="key in sides" :key="key" class="side" :aria-label="titles[key]">
        <strong>{{ titles[key] }}</strong>
        <FlowCanvas :ref="el => register(key, el)" compact :image="images[key]!" :graph="diff[key].graph"
          :nodes="show ? diff[key].nodes : nodeMarks" :links="show ? diff[key].links : linkMarks"
          @node="locate" @mismatch="error = '这两份图的节点或连线无法全部对应，请对照源码查看。'" />
      </div>
    </template>
    <div class="navigator" v-if="!error && images.before">
      <span v-if="partial">部分语法需核对源码</span>
      <span v-else-if="!diff.changes.length">未识别到节点或连线变化，排版和其他改动请对照源码。</span>
      <template v-if="diff.changes.length">
        <span v-if="picked" aria-live="polite" class="description" :title="picked.text">
          <b :class="picked.kind">{{ kinds[picked.kind] }}{{ picked.to ? '连线' : '节点' }}</b>{{ picked.text }}
        </span>
        <span v-else class="description">点击上方数字逐项定位，也可点图中节点查看两侧位置</span>
        <button type="button" aria-label="上一处变化" @click="move(-1)"><ChevronLeft :size="15"/></button>
        <span>{{ pointer === -1 ? '定位变化' : (pointer + 1) + ' / ' + diff.changes.length }}</span>
        <button type="button" aria-label="下一处变化" @click="move(1)"><ChevronRight :size="15"/></button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.visual { min-height: 0; min-width: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-template-rows: auto minmax(0, 1fr) auto; gap: 8px 12px; font: 13px/1.55 var(--font-sans); color: var(--text-secondary); }
.legend, .navigator, label { display: flex; align-items: center; gap: 8px; }
.legend, .navigator, .empty { grid-column: 1 / -1; min-width: 0; }
.empty { display: grid; place-items: center; }
.summary { min-width: 0; display: grid; gap: 3px; font-size: 12px; }
.group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.group:empty { display: none; }
.group button { border: 1px solid transparent; cursor: pointer; }
.group button:hover, .group button[aria-pressed="true"] { border-color: currentColor; }
.group:last-child button { background: transparent; font-weight: 500; }
.legend label { flex: none; }
.group button, .description b { border-radius: 6px; padding: 3px 9px; font-size: 12px; font-weight: 600; }
.added { color: #047857; background: #dcfce7; }
.removed { color: #be123c; background: #ffe4e6; }
.changed { color: #a94e0b; background: #ffedd5; }
label { margin-left: auto; font-size: 12px; cursor: pointer; gap: 4px; }
input { accent-color: var(--primary-strong); }
.side { display: grid; grid-template-rows: auto minmax(0,1fr); border-radius: 10px; border: var(--line); overflow: hidden; }
.side strong { text-align: center; font-size: 12px; padding: 5px; border-bottom: var(--line); }
.side :deep(.paper g.node) { cursor: pointer; }
.navigator { font-size: 12px; white-space: nowrap; }
.description { min-width: 0; flex: 1; padding-block: 4px; overflow: hidden; text-overflow: ellipsis; }
.description b { margin-right: 5px; }
.navigator button { display: grid; place-items: center; cursor: pointer; border: var(--line-strong); color: var(--primary-strong);
  background: white; height: 26px; width: 28px; border-radius: 7px; }
.navigator button:hover { background: var(--surface-hover); }
</style>
