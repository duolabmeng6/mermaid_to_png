<script setup lang="ts">
import { plainDiagram } from '../utils/plainDiagram'
import { ref, watch } from 'vue'
import type { DocumentSettings } from '../utils/workDocuments'
import { renderMermaidDiagram } from '../composables/useMermaidRenderer'
import { createSvgBlob, resolveBackgroundColor } from '../utils/exportDiagram'
import { scanMermaid } from '../utils/extractMermaidBlocks'

const props = defineProps<{ compact?: boolean; code: string; settings: DocumentSettings; label: string; empty: string }>()
const emit = defineEmits<{ rendered: [] }>()
const images = ref<string[]>([])
const error = ref('')
watch(() => props.code, (code, _, cleanup) => {
  images.value = []
  error.value = ''
  if (!code.trim()) return
  const controller = new AbortController()
  const { signal } = controller
  const urls: string[] = []
  const timer = window.setTimeout(async () => {
    try {
      const { theme, layout, nodeSizing, background } = props.settings
      const { blocks, open } = scanMermaid(props.compact ? plainDiagram(code)?.code ?? code : code)
      if (open && !props.compact) throw new Error('第 ' + open.line + ' 行的 Mermaid 代码块尚未闭合')
      if (!blocks.length) throw new Error('请添加 Mermaid 代码块')
      for (const block of props.compact ? blocks.slice(0, 1) : blocks) {
        const result = await renderMermaidDiagram(block.code, theme, layout, nodeSizing, { signal })
        if (signal.aborted) return
        urls.push(URL.createObjectURL(createSvgBlob(result.svg, resolveBackgroundColor(background, theme))))
      }
      images.value = urls
      emit('rendered')
    } catch (e) {
      if (!signal.aborted) error.value = (e as Error).message || '暂时无法预览'
    }
  }, props.compact ? 280 : 120)
  cleanup(() => {
    window.clearTimeout(timer)
    controller.abort()
    urls.forEach(url => URL.revokeObjectURL(url))
  })
}, { immediate: true })
</script>

<template>
  <component :is="compact ? 'span' : 'div'" class="canvas" :class="{ multiple: images.length > 1 }">
    <template v-if="images.length">
      <img v-for="(url, i) in images" :key="url" :src="url" :alt="images.length > 1 ? label + ' ' + (i+1) : label">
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
