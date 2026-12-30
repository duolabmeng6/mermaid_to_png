<script setup lang="ts">
import { ExampleGallery, TableImport } from './studioDialogs'
import { plainDiagram } from "../utils/plainDiagram"
import { computed, ref, nextTick, onBeforeUnmount } from 'vue'
import { flowDocumentTitle, MAX_TITLE_LENGTH } from '../utils/workDocuments'
import { isComposingKey, whenIdle } from '../utils/editorInteraction'
import { insertFlowchartNode } from '../utils/editFlowchartNode'
import { Workflow, Network, LayoutGrid, Sparkles, FileUp, Table2 } from '@lucide/vue'
defineProps<{ disabled: boolean; configured: boolean }>()
const emit = defineEmits<{ generate: [source: string]; first: [source: string, id: string, title: string]; start: [kind: 'flowchart' | 'mindmap' | 'blank']; templates: []; table: [text: string]; assistant: []; importFile: []; dismiss: [] }>()
onBeforeUnmount(whenIdle(TableImport.prepare, 350))
const text = ref('')
const hint = ref('')
function generate() {
  if (!plainDiagram(text.value)) {
    hint.value = '请写至少两步，用箭头或换行分隔。脑图请用空格缩进。'
    return
  }
  emit('generate', text.value)
}
const naming = ref(false)
const field = ref<HTMLInputElement>()
const label = ref('')
const trigger = ref<HTMLButtonElement>()
const customTitle = ref<string>()
const title = computed({
  get: () => customTitle.value ?? flowDocumentTitle(label.value),
  set: value => { customTitle.value = value },
})
function cancel() {
  naming.value = false
  nextTick(() => trigger.value?.focus())
}
function onKey(event: KeyboardEvent) {
  if (isComposingKey(event)) return
  if (event.key === 'Escape') {
    event.preventDefault()
    cancel()
  } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
    event.preventDefault()
    if (!event.repeat) create()
  }
}
function create() {
  if (!label.value.trim()) return
  const node = insertFlowchartNode('flowchart TD', 'rectangle', label.value.trim())
  if (node) emit('first', node.source, node.nodeId, title.value.trim() || flowDocumentTitle(label.value))
}
</script>

<template>
  <section aria-label="首次使用" class="welcome">
    <header v-if="naming"><strong>从第一步开始</strong></header>
    <header v-else><strong>今天想画点什么？</strong><button @click="$emit('dismiss')">跳过，直接编辑</button></header>
    <form v-if="naming" @submit.prevent="create" @keydown.stop="onKey">
      <p>输入一个动作，开始绘图后点「下一步」继续添加。</p>
      <label>第一步做什么？
        <input ref="field" v-model="label" maxlength="5000" aria-label="第一个节点名称" placeholder="例如，提交报销申请" />
      </label>
      <div class="title-field"><label for="welcome-title">文档名称</label>
        <small v-if="customTitle === undefined">自动命名，可修改</small>
        <button v-else type="button" class="reset" @click="customTitle = undefined">恢复自动命名</button>
        <input id="welcome-title" v-model="title" aria-label="流程图文档名称" :maxlength="MAX_TITLE_LENGTH"
          @blur="!title.trim() && (customTitle = undefined)" />
      </div>
      <footer>
        <button type="button" @click="cancel">取消</button>
        <button :disabled="disabled || !label.trim()">开始绘图</button>
      </footer>
    </form>
    <template v-else>
      <p>点「画流程图」从零开始。也可以双击右侧示例的节点改名。</p>
      <div class="choices">
        <button ref="trigger" :disabled="disabled" @click="naming = true; nextTick(() => field?.focus())"><Workflow />画流程图</button>
        <button :disabled="disabled" @click="$emit('start', 'mindmap')"><Network />画思维导图</button>
        <button @pointerenter.once="ExampleGallery.prepare" @focus.once="ExampleGallery.prepare" @click="$emit('templates')"><LayoutGrid />挑选模板</button>
        <button @click="$emit('assistant')"><Sparkles />AI 帮我画<small v-if="!configured">需配置</small></button>
      </div>
      <textarea v-model="text" rows="2" maxlength="12000" aria-label="文字绘图" placeholder="输入文字，离线绘图。例：提交申请 → 主管审批 → 财务打款" @input="hint = ''" />
      <small v-if="hint" role="status">{{ hint }}</small>
      <button class="generate" :disabled="disabled || !text.trim()" @click="generate">立即生成 · 本地预览</button>
      <footer>
        <button :disabled="disabled" @click="$emit('start', 'blank')">新建空白稿粘贴代码</button>
        <button :disabled="disabled" @pointerenter.once="TableImport.prepare" @focus.once="TableImport.prepare"
          @click="$emit('table', text)"><Table2 />表格转流程图</button>
        <button :disabled="disabled" @click="$emit('importFile')"><FileUp />导入文件</button>
      </footer>
    </template>
  </section>
</template>

<style scoped>
form > label, form .title-field { display: grid; align-items: center; grid-template-columns: 1fr auto; gap: 6px; font-size: 13px; font-weight: 600; margin-bottom: 14px; }
form small { color: var(--text-muted); }
form .reset { color: var(--primary-strong); padding: 0; }
form footer { justify-content: flex-end; gap: 8px; margin-bottom: 6px; }
form footer button { padding: 9px 15px; font-size: 13px; }
form footer button:first-child:enabled:not(:hover) { background: white; border: var(--line); }
input { grid-column: 1 / -1; font: 14px var(--font-sans); min-width:0; padding:10px; border:1px solid #a5b4fc; border-radius:8px }
form footer button:last-child { background:var(--primary-strong); color:white; padding-inline:12px }
.welcome { margin: 12px 14px; max-height: 70%; overflow:auto; flex:none; padding: 14px 16px 8px; background: linear-gradient(120deg,#f4f4ff,#f4faff); border: 1px solid #dce1fa; border-radius: 16px; color: var(--text-primary); }
header, footer, button { display:flex; align-items:center; justify-content:space-between; gap:6px }
header { font-size:19px; margin-bottom:9px }
p { margin:0 0 10px; color:var(--text-secondary); font-size:12px; line-height:1.6 }
footer { justify-content:center; gap:16px; margin-top:6px }
button { border:0; background:transparent; color:var(--text-secondary); cursor:pointer; font:500 12px var(--font-sans); padding:5px; border-radius:8px }
.choices { display:grid; grid-template-columns:repeat(2,1fr); gap:8px }
.choices button { background:white; border:1px solid #dde4f4; padding:10px; font-size:14px; justify-content:center; font-weight:600 }
button:hover:enabled { color:var(--primary-strong); background:#ebeaff }
button:disabled { opacity:.6; cursor:default }
svg { width:17px; height:17px; color:var(--primary-strong) }
small { font-weight:400; font-size:11px }
textarea { margin-top:10px; width:100%; border:1px solid #d2d9f6; border-radius:9px; padding:9px; font:13px/1.5 var(--font-sans); resize:vertical }
button.generate { background:var(--primary-strong); color:white; width:100%; justify-content:center; padding:9px; font-weight:600 }
button.generate:hover:enabled, form footer button:last-child:hover:enabled { background:#4338ca; color:white }
</style>
