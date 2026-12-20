<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { DavSync } from '../composables/useDavSync'
import { readDav } from '../utils/webDav'

const props = defineProps<{ sync: DavSync }>()
const { titles, directory, connection } = props.sync
const { unknown } = titles
const running = ref(false)
const skipped = ref(new Set<string>())
const remaining = computed(() => unknown.value.filter(item => !skipped.value.has(item.name)))
let task: AbortController | undefined
function cancel() {
  task?.abort()
  task = undefined
  running.value = false
}
watch([connection, directory.entries], () => { cancel(); skipped.value.clear() })
onBeforeUnmount(cancel)
async function lookup() {
  const session = connection.value
  if (!session || running.value) return
  if (!remaining.value.length) skipped.value.clear()
  const list = remaining.value.slice(0, 10)
  const controller = task = new AbortController()
  running.value = true
  async function worker() {
    while (list.length && !controller.signal.aborted) {
      const entry = list.shift()!
      try {
        const file = await readDav(session!, entry, controller.signal)
        if (!controller.signal.aborted && file.kind === 'document') titles.remember(entry, file.document.title)
      } catch (error) {
        if (controller.signal.aborted) return
        skipped.value.add(entry.name)
        if (directory.handleFailure(session!, error)) { cancel(); return }
      }
    }
  }
  try { await Promise.all([worker(), worker()]) }
  finally { if (task === controller) cancel() }
}
</script>

<template>
  <div v-if="unknown.length || running" class="lookup" role="status">
    <span>{{ skipped.size ? skipped.size + ' 份未能读取' : '已查文件名和已知标题' }}</span>
    <button v-if="running" type="button" @click="cancel">停止读取</button>
    <button v-else type="button" :disabled="!sync.canRequest.value" aria-label="读取远端标题"
      title="仅读取本目录中的文档以匹配标题，每批最多 10 份，不会导入或修改文件" @click="lookup">
      {{ remaining.length ? '读取标题 · ' + Math.min(10, remaining.length) + ' 份' : '重试' }}
    </button>
  </div>
</template>

<style scoped>
.lookup { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 12px; color: var(--text-muted); font: 12px var(--font-sans); background: var(--surface-soft); }
.lookup button { padding: 4px 7px; border-radius: 6px; border: none; background: #eeefff; color: var(--primary-strong); font: inherit; cursor: pointer; }
.lookup button:disabled { opacity: .6; cursor: default; }
</style>
