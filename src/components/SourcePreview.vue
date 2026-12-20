<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import type { syncPreview } from '../utils/syncPreview'

const props = defineProps<{ preview: ReturnType<typeof syncPreview> }>()
const pane = ref<HTMLPreElement>()

// The parent dialog is still closed when the child is first mounted.
watch(() => props.preview, async () => {
  await nextTick()
  const pre = pane.value
  if (!pre) return
  const mark = pre.querySelector('mark')
  pre.scrollTop = mark ? mark.offsetTop - pre.clientHeight / 3 : 0
}, { immediate: true })
</script>

<template>
  <pre ref="pane" tabindex="0">{{ preview.before }}<mark v-if="preview.line" :class="{ point: !preview.mark.trim() }">{{ preview.mark }}</mark>{{ preview.after || (!preview.before && !preview.mark ? '空白文档' : '') }}</pre>
</template>

<style scoped>
pre { position: relative; }
mark { background: #fff0c7; color: #754506; border-radius: 3px; }
mark.point { border-left: 2px solid #ad6605; }
</style>
