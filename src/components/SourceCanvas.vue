<script setup lang="ts">
import { watch } from 'vue'
import { plainDiagram } from '../utils/plainDiagram'
import { usePreviewImages } from '../composables/usePreviewImages'
import type { DocumentSettings } from '../utils/workDocuments'
import { scanMermaid } from '../utils/extractMermaidBlocks'

const props = defineProps<{ compact?: boolean; live?: boolean; code: string; settings: DocumentSettings; label: string; empty: string }>()
const emit = defineEmits<{ rendered: [valid: boolean | undefined] }>()
if (props.live) watch(() => props.code, () => emit('rendered', undefined))
const { images, error } = usePreviewImages(() => props.code, () => props.settings, code => {
  if (!code.trim()) return []
  const { blocks, open } = scanMermaid(props.compact ? plainDiagram(code)?.code ?? code : code)
  if (open && !props.compact) throw new Error('第 ' + open.line + ' 行的 Mermaid 代码块尚未闭合')
  if (!blocks.length) throw new Error('请添加 Mermaid 代码块')
  return props.compact ? [blocks[0].code] : blocks.map(block => block.code)
}, valid => emit('rendered', valid), props.live)
</script>

<template>
  <component :is="compact ? 'span' : 'div'" class="canvas" :class="{ multiple: images.length > 1 }">
    <template v-if="images.length">
      <img v-for="(url, i) in images" :key="i" :src="url" :alt="images.length > 1 ? label + ' ' + (i+1) : label">
    </template>
    <span v-else-if="compact">{{ error ? '无预览' : code.trim() ? '…' : '空白' }}</span>
    <pre v-else-if="error">{{ error }}</pre>
    <span v-else>{{ code.trim() ? '正在绘图…' : empty }}</span>
  </component>
</template>

<style scoped>
.canvas { width: 100%; height: 100%; padding: 14px; min-width: 0; min-height: 0; border: var(--line); border-radius: 10px; font: 13px/1.7 monospace; overflow: auto; color: var(--text-primary); }
.canvas pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; color: #b44325; }
.canvas { display: grid; grid-template: minmax(0,1fr) / minmax(0,1fr); place-items: center; }
.canvas.multiple { grid-template-rows: none; grid-auto-rows: minmax(170px, 1fr); gap: 12px; }
.canvas pre { border: none; }
.canvas img { width: 100%; height: 100%; object-fit: contain; min-height: 0; }
</style>
