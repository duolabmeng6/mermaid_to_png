<script setup lang="ts">
import { useLazyDialog } from '../composables/useLazyDialog'
import { StickyNote } from '@lucide/vue'
import { computed, ref } from 'vue'
import { normalizeNodeAnnotation, type NodeAnnotation } from '../utils/nodeAnnotation'
const props = defineProps<{ source: string }>()
const emit = defineEmits<{ apply: [id: string, value: NodeAnnotation]; closed: [] }>()
const { dialog, mounted, show, closed } = useLazyDialog(() => emit('closed'))
const nodeId = ref('')
const label = ref('')
const annotation = ref<NodeAnnotation>({ note: '', url: '' })
const error = ref('')
let originalSource = ''
const safeLink = computed(() => { try { return normalizeNodeAnnotation(annotation.value).url } catch { return '' } })
function open(id: string, text: string, value: NodeAnnotation | null) {
  originalSource = props.source
  nodeId.value = id
  label.value = text
  annotation.value = { ...(value ?? { note: '', url: '' }) }
  error.value = ''
  void show()
}
function save() {
  if (originalSource !== props.source) { error.value = '源码已变化，请关闭后重新打开备注。'; return }
  try {
    emit('apply', nodeId.value, normalizeNodeAnnotation(annotation.value))
    dialog.value?.close()
  } catch (cause) { error.value = cause instanceof Error ? cause.message : '保存失败。' }
}
defineExpose({ open })
</script>

<template>
  <dialog v-if="mounted" ref="dialog" aria-labelledby="node-note-title" @close="closed">
    <form class="node-options" @submit.prevent="save">
      <h3 id="node-note-title"><StickyNote :size="19" aria-hidden="true" />备注与链接</h3>
      <p class="node-title">{{ label }}</p>
      <p>备注随文档保存，导出的 PNG 不含备注。清空后保存即可移除。</p>
      <label>备注<textarea v-model="annotation.note" maxlength="4000" rows="6" /></label>
      <label>资料链接<input v-model="annotation.url" type="url" maxlength="2048" placeholder="https://…" /></label>
      <a v-if="safeLink" :href="safeLink" target="_blank" rel="noopener noreferrer">在新标签页打开链接</a>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="actions"><button type="button" @click="dialog?.close()">取消</button><button type="submit">保存备注</button></div>
    </form>
  </dialog>
</template>

<style scoped>
dialog { width: 520px; max-height: 85dvh; padding: 22px; }
.node-options .node-title { background: var(--surface-soft); color: var(--text-primary); padding: 8px 12px; border-radius: 8px; max-height: 90px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
textarea { resize: vertical; }
a { color: var(--primary-strong); font-size: 12px; }
</style>
