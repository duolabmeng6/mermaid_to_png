<script setup lang="ts">
import { plainDiagram } from "../utils/plainDiagram"
import { computed, ref, nextTick } from 'vue'
import { insertFlowchartNode } from '../utils/editFlowchartNode'
import { Workflow, Network, LayoutGrid, Sparkles, FileUp } from '@lucide/vue'
defineProps<{ disabled: boolean; configured: boolean }>()
const emit = defineEmits<{ generate: [source: string]; first: [source: string, id: string, title: string]; start: [kind: 'flowchart' | 'mindmap' | 'blank']; templates: []; assistant: []; importFile: []; dismiss: [] }>()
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
const customTitle = ref('')
const proposedTitle = computed(() => {
  const step = label.value.trim()
  const topic = step.match(/报销|请假|退款|采购|入职|离职|出差|付款/)?.[0]
  return topic ? topic + '流程图' : step ? step.slice(0, 32) + '流程图' : '我的流程图'
})
function create() {
  if (!label.value.trim()) return
  const node = insertFlowchartNode('flowchart TD', 'rectangle', label.value.trim())
  if (node) emit('first', node.source, node.nodeId, customTitle.value.trim() || proposedTitle.value)
}
</script>

<template>
  <section aria-label="首次使用" class="welcome">
    <header><strong>今天想画点什么？</strong><button @click="$emit('dismiss')">跳过，直接编辑</button></header>
    <p>试试右侧示例，双击节点改文字，单击节点后点「＋ 下一步」继续画。</p>
    <form v-if="naming" @submit.prevent="create" @keydown.esc.stop="naming = false">
      <input ref="field" v-model="label" aria-label="第一个节点名称" placeholder="第一步叫什么？例如：提交申请" />
      <button type="button" @click="naming = false">取消</button>
      <button :disabled="disabled || !label.trim()">开始绘图</button>
    </form>
    <label v-if="naming" class="suggest-name">文档名称
      <input v-model="customTitle" maxlength="80" :placeholder="proposedTitle" @keydown.enter.prevent="!$event.isComposing && create()" />
    </label>
    <div v-else>
      <button :disabled="disabled" @click="naming = true; nextTick(() => field?.focus())"><Workflow />画流程图</button>
      <button :disabled="disabled" @click="$emit('start', 'mindmap')"><Network />画思维导图</button>
      <button @click="$emit('templates')"><LayoutGrid />挑选模板</button>
      <button @click="$emit('assistant')"><Sparkles />AI 帮我画<small v-if="!configured">需配置</small></button>
    </div>
    <template v-if="!naming">
      <textarea v-model="text" rows="2" maxlength="12000" aria-label="文字绘图" placeholder="输入文字，离线绘图。例：提交申请 → 主管审批 → 财务打款" @input="hint = ''" />
      <small v-if="hint" role="status">{{ hint }}</small>
      <button class="generate" :disabled="disabled || !text.trim()" @click="generate">立即生成 · 本地预览</button>
    </template>
    <footer>
      <button :disabled="disabled" @click="$emit('start', 'blank')">新建空白稿粘贴代码</button>
      <button :disabled="disabled" @click="$emit('importFile')"><FileUp />导入文件</button>
    </footer>
  </section>
</template>

<style scoped>
form { display:flex; gap:8px; margin:15px 0 }
input { flex:1; min-width:0; padding:10px; border:1px solid #a5b4fc; border-radius:8px }
form button:last-child { background:var(--primary-strong); color:white; padding-inline:12px }
.welcome { margin: 12px 14px; max-height: 70%; overflow:auto; flex:none; padding: 14px 16px 8px; background: linear-gradient(120deg,#f4f4ff,#f4faff); border: 1px solid #dce1fa; border-radius: 16px; color: var(--text-primary); }
header, footer, button { display:flex; align-items:center; justify-content:space-between; gap:6px }
header { font-size:19px; margin-bottom:9px }
p { margin:0 0 10px; color:var(--text-secondary); font-size:12px; line-height:1.6 }
footer { justify-content:center; gap:16px; margin-top:6px }
button { border:0; background:transparent; color:var(--text-secondary); cursor:pointer; font:500 12px var(--font-sans); padding:5px; border-radius:8px }
div { display:grid; grid-template-columns:repeat(2,1fr); gap:8px }
div button { background:white; border:1px solid #dde4f4; padding:10px; font-size:14px; justify-content:center; font-weight:600 }
button:hover:enabled { color:var(--primary-strong); background:#ebeaff }
button:disabled { opacity:.6; cursor:default }
svg { width:17px; height:17px; color:var(--primary-strong) }
small { font-weight:400; font-size:11px }
textarea { margin-top:10px; width:100%; border:1px solid #d2d9f6; border-radius:9px; padding:9px; font:13px/1.5 var(--font-sans); resize:vertical }
button.generate { background:var(--primary-strong); color:white; width:100%; justify-content:center; padding:9px; font-weight:600 }
button.generate:hover:enabled, form button:last-child:hover:enabled { background:#4338ca; color:white }
.suggest-name { display:flex; align-items:center; gap:10px; font-size:13px; color:var(--text-secondary); margin:8px 0 }
</style>
