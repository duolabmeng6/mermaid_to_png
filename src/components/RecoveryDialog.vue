<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { History } from '@lucide/vue'
import { renderMermaidDiagram } from '../composables/useMermaidRenderer'
import { createSvgBlob, resolveBackgroundColor } from '../utils/exportDiagram'
import type { DocumentSettings } from '../utils/workDocuments'

const props = defineProps<{ source: string; settings: DocumentSettings }>()
const emit = defineEmits<{ close: []; restore: [] }>()
const modal = ref<HTMLDialogElement>()
const image = ref('')
const error = ref(false)
const controller = new AbortController()
onMounted(async () => {
  modal.value?.showModal()
  const { theme, layout, nodeSizing, background } = props.settings
  const { signal } = controller
  try {
    const result = await renderMermaidDiagram(props.source, theme, layout, nodeSizing, { signal })
    if (!signal.aborted) image.value = URL.createObjectURL(createSvgBlob(result.svg, resolveBackgroundColor(background, theme)))
  } catch { error.value = true }
})
onBeforeUnmount(() => {
  controller.abort()
  if (image.value) URL.revokeObjectURL(image.value)
})
</script>

<template>
  <dialog ref="modal" aria-labelledby="recovery-title" @close="emit('close')">
    <h3 id="recovery-title"><History :size="19" />上次可用版</h3>
    <p>恢复时只替换出错的这张图，可撤销。关联的文档会按原设置同步。</p>
    <section>
      <pre>{{ source }}</pre>
      <img v-if="image" :src="image" alt="上次可用版的图表预览" />
      <p v-else>{{ error ? '这个版本暂时也无法渲染，请检查左侧源码。' : '正在核对预览…' }}</p>
    </section>
    <footer>
      <button type="button" autofocus @click="emit('close')">保留当前稿</button>
      <button type="button" :disabled="!image" class="primary" @click="emit('restore')">恢复这张图</button>
    </footer>
  </dialog>
</template>

<style scoped>
dialog { width: min(850px, 90vw); padding: 24px; border: 1px solid var(--border); border-radius: 18px; color: var(--text-primary); }
dialog::backdrop { background: #14234766; }
h3, footer { display: flex; gap: 10px; align-items: center; margin: 0; }
p { color: var(--text-muted); font-size: 13px; }
section { display: grid; grid-template-columns: 1fr 1fr; height: min(48vh, 470px); overflow: hidden; border: 1px solid var(--border); border-radius: 10px; }
img, pre { width: 100%; height: 100%; min-width: 0; min-height: 0; margin: 0; padding: 14px; object-fit: contain; }
pre { font-size: 13px; line-height: 1.65; overflow: auto; background: var(--surface-soft); }
footer { justify-content: flex-end; margin-top: 18px; }
button { background: white; border: 1px solid var(--border); border-radius: 9px; padding: 9px 15px; font: 600 13px var(--font-sans); color: var(--text-secondary); cursor: pointer; }
.primary { color: white; background: var(--primary-strong); }
.primary:disabled { opacity: .5; cursor: default; }
</style>
