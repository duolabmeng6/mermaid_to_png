<script setup lang="ts">
import { ref, nextTick } from 'vue'
import { insertFlowchartNode } from '../utils/editFlowchartNode'
import { Workflow, Network, LayoutGrid, Sparkles, FileUp } from '@lucide/vue'
defineProps<{ disabled: boolean; configured: boolean }>()
const emit = defineEmits<{ first: [source: string, id: string]; start: [kind: 'flowchart' | 'mindmap' | 'blank']; templates: []; assistant: []; importFile: []; dismiss: [] }>()
const naming = ref(false)
const field = ref<HTMLInputElement>()
const label = ref('')
function create() {
  if (!label.value.trim()) return
  const node = insertFlowchartNode('flowchart TD', 'rectangle', label.value.trim())
  if (node) emit('first', node.source, node.nodeId)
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
    <div v-else>
      <button :disabled="disabled" @click="naming = true; nextTick(() => field?.focus())"><Workflow />画流程图</button>
      <button :disabled="disabled" @click="$emit('start', 'mindmap')"><Network />画思维导图</button>
      <button @click="$emit('templates')"><LayoutGrid />挑选模板</button>
      <button @click="$emit('assistant')"><Sparkles />AI 帮我画<small v-if="!configured">需配置</small></button>
    </div>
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
.welcome { margin: 8px 16px 12px; padding: 14px 16px 8px; background: linear-gradient(120deg,#f4f4ff,#f4faff); border: 1px solid #dce1fa; border-radius: 16px; color: var(--text-primary); }
header, footer, button { display:flex; align-items:center; justify-content:space-between; gap:6px }
header { font-size:16px; margin-bottom:9px }
p { margin:0 0 10px; color:var(--text-secondary); font-size:12px; line-height:1.6 }
footer { justify-content:center; gap:16px; margin-top:6px }
button { border:0; background:transparent; color:var(--text-secondary); cursor:pointer; font:500 12px var(--font-sans); padding:5px; border-radius:8px }
div { display:grid; grid-template-columns:repeat(2,1fr); gap:8px }
div button { background:white; border:1px solid #dde4f4; padding:10px; font-size:14px; justify-content:center; font-weight:600 }
button:hover:enabled { color:var(--primary-strong); background:#ebeaff }
button:disabled { opacity:.6; cursor:default }
svg { width:17px; height:17px; color:var(--primary-strong) }
small { font-weight:400; font-size:11px }
</style>
