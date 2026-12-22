<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ArrowRight, Network, Sparkles, Workflow, X } from '@lucide/vue'
import { insertFlowchartNode } from '../utils/editFlowchartNode'
import { updateMindmapNodeLabel } from '../utils/editMindmapNode'
import { isComposingKey } from '../utils/editorInteraction'

const props = defineProps<{ aiReady: boolean; fullscreen: boolean; canvasOnly?: boolean; suggestTitle: (step: string) => string | undefined }>()
const emit = defineEmits<{ start: [source: string, id: string, nameFrom?: string, canvas?: boolean]; assistant: [] }>()
const kind = ref<'flow' | 'mind'>()
const label = ref('')
const useTitle = ref(false)
const useCanvas = ref(false)
const suggestion = computed(() => kind.value === 'flow' && props.suggestTitle(label.value))
const input = ref<HTMLInputElement>()
let previous: HTMLElement | undefined
function begin(event: MouseEvent, type: 'flow' | 'mind') {
  previous = event.currentTarget as HTMLElement
  kind.value = type
  nextTick(() => input.value?.focus())
}
function cancel() {
  kind.value = undefined
  label.value = ''
  useTitle.value = false
  useCanvas.value = false
  nextTick(() => previous?.focus())
}
function create() {
  if (!label.value.trim()) return
  if (kind.value === 'mind') {
    const source = updateMindmapNodeLabel('mindmap\n  root((中心主题))', 0, label.value)
    if (source) emit('start', source, 'node_0', undefined, useCanvas.value)
  } else {
    const first = insertFlowchartNode('flowchart TD', 'rectangle', label.value)
    if (first) emit('start', first.source, first.nodeId, useTitle.value && suggestion.value ? label.value : undefined, useCanvas.value)
  }
}
function keydown(event: KeyboardEvent) {
  if (isComposingKey(event)) return
  if (event.key === 'Escape') { event.preventDefault(); cancel() }
  else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
    event.preventDefault()
    if (!event.repeat) create()
  }
}
</script>

<template>
  <div class="empty-state starter" @pointerdown.stop @click.stop @dblclick.stop>
    <div v-show="!kind">
      <h3>从哪里开始？</h3>
      <div class="options">
        <button type="button" @click="begin($event, 'flow')"><Workflow />画第一个节点</button>
        <button type="button" @click="begin($event, 'mind')"><Network />从脑图开始</button>
        <button v-if="!fullscreen" type="button" aria-label="用一句话生成" class="assistant" @click="emit('assistant')"><Sparkles />用一句话生成<small v-if="!aiReady">需先配置 AI 模型</small></button>
      </div>
      <p>也可以在编辑器直接粘贴 Markdown 或 Mermaid 源码</p>
    </div>
    <div v-if="kind" class="naming" @keydown.stop="keydown">
      <h3>{{ kind === 'flow' ? '第一个流程节点' : '脑图中心主题' }}</h3>
      <div class="line">
        <input ref="input" v-model="label" aria-describedby="first-node-keys" :aria-label="kind === 'flow' ? '节点名称' : '中心主题'"
          :placeholder="kind === 'flow' ? '例如，收到退款申请' : '例如，年度规划'" maxlength="5000" />
        <button type="button" class="create" :disabled="!label.trim()" @click="create">创建 <ArrowRight :size="15" /></button>
        <button type="button" aria-label="取消创建节点" title="取消（Esc）" @click="cancel"><X :size="16" /></button>
      </div>
      <div class="preferences">
        <label v-if="!canvasOnly && !fullscreen" title="可以随时从左侧展开源码">
          <input v-model="useCanvas" type="checkbox" />创建后只看画布
        </label>
        <label v-if="suggestion">
          <input v-model="useTitle" type="checkbox" />
          <span :title="suggestion">同时将文档命名为「{{ suggestion }}」</span>
        </label>
      </div>
      <p id="first-node-keys">Enter 创建，Esc 取消。创建后{{ kind === 'flow' ? '点「下一步」继续画。' : '按 Tab 添加下级。' }}</p>
    </div>
  </div>
</template>

<style scoped>
.starter { background: radial-gradient(#7484b024 .8px, transparent .9px) center / 18px 18px, #fcfdff; color: var(--text-primary); }
.starter h3 { margin: 0; font-size: 18px; letter-spacing: -.2px; color: var(--text-primary); }
.starter p { margin: 0; color: var(--text-muted); font-size: 13px; }
.options, .line, button { display: flex; justify-content: center; align-items: center; gap: 10px; }
.options, .line { margin: 20px 0; flex-wrap: wrap; }
button { background: white; color: var(--text-secondary); border: 1px solid var(--border); border-radius: 12px; font: 600 13px var(--font-sans); cursor: pointer; }
.options button { flex-direction: column; min-width: 120px; min-height: 91px; box-shadow: 0 3px 9px #303e7210; }
.options svg { color: var(--primary-strong); width: 22px; height: 22px; }
.assistant small { color:var(--text-muted); font-size:11px }
.options button:nth-child(2) svg { color: #0c8a80; }
.options .assistant svg { color: #8b51bb; }
button:hover:enabled { background: #f5f6ff; border-color: #a8aafa; color: var(--primary-strong); }
.preferences { display: flex; justify-content: center; flex-wrap: wrap; gap: 10px 18px; margin: -4px 0 15px; }
.preferences:empty { display: none; }
.preferences label { display: inline-flex; align-items: center; max-width: min(360px, 100%); gap: 6px; cursor: pointer; font-size: 13px; color: var(--text-secondary); }
.preferences input { width: 16px; height: 16px; flex: none; margin: 0; accent-color: var(--primary-strong); }
.preferences span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.line { flex-wrap: nowrap; gap: 7px; }
.line input, .line button { min-height: 40px; padding: 0 11px; border-radius: 9px; }
.line input { min-width: 0; width: min(254px, 25vw); border: 1px solid var(--border-strong); font: 14px var(--font-sans); }
.line button { gap: 5px; }
.create, .create:hover:enabled { background: var(--primary-strong); color: white; }
.create:disabled { opacity: .5; cursor: default; }
@media (display-mode: fullscreen) { .assistant { display: none; } }
</style>
