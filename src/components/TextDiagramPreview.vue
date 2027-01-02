<script setup lang="ts">
import { Check, Sparkles } from '@lucide/vue'
import { ref, watch } from 'vue'
import type { DiagramExample } from '../types/diagram'
import type { DocumentSettings } from '../utils/workDocuments'
import SourceCanvas from './SourceCanvas.vue'

const props = defineProps<{ diagram: DiagramExample; settings: DocumentSettings; busy: boolean; synced: boolean }>()
defineEmits<{ use: []; copy: []; edit: [] }>()
const ready = ref<boolean>()
watch(() => props.diagram.code, () => { ready.value = undefined })
</script>

<template>
  <section class="panel text-preview">
    <header><Sparkles :size="19" />已识别为{{ diagram.id === 'plain-table' ? '流程表格' : diagram.id === 'plain-flow' ? '流程步骤' : '思维导图大纲' }}<small v-if="ready === undefined" role="status">更新预览中…</small></header>
    <SourceCanvas live :aria-busy="ready === undefined" :code="diagram.code" :settings="settings" label="文字转换预览" empty="" @rendered="ready = $event" />
    <p>本地预览 · 使用后可撤销，原文保留在版本历史中。{{ synced ? '当前文档已关联 WebDAV，修改会按原设置同步。' : '' }}</p>
    <footer>
      <button @click="$emit('edit')">继续编辑文字</button>
      <button :disabled="!ready || busy" @click="$emit('copy')">另存副本</button>
      <button class="use" :disabled="!ready || busy" @click="$emit('use')"><Check :size="16" />使用这张图</button>
    </footer>
  </section>
</template>

<style scoped>
.text-preview { display:grid; grid-template-rows:auto minmax(0,1fr) auto auto; padding:18px; gap:14px }
header, footer, button { display:flex; gap:8px; align-items:center }
header { color:var(--primary-strong); font-weight:650 }
small { color:var(--text-secondary); font-weight:400; font-size:12px }
p { margin:0; font-size:13px; color:var(--text-secondary) }
button { padding:9px 14px; font:600 13px var(--font-sans); color:var(--text-secondary); background:white; border:var(--line); border-radius:9px; }
button:first-child { margin-right:auto }
.use { background:var(--primary-strong); color:white }
button:hover:enabled { border-color:var(--primary-strong) }
</style>
