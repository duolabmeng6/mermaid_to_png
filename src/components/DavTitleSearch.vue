<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { DavSync } from '../composables/useDavSync'

const props = defineProps<{ sync: DavSync }>()
const { titles, directory } = props.sync
const { available } = directory
const { unknown } = titles
const task = shallowRef<AbortController>()
const skipped = ref(new Set<string>())
const remaining = computed(() => unknown.value.filter(item => !skipped.value.has(item.name)))
function cancel() {
  task.value?.abort()
  task.value = undefined
}
// A failure from either worker can pause the entire directory. Stop before
// another queued GET can start, including while the device is going offline.
watch([available, directory.entries], () => { cancel(); skipped.value.clear() }, { flush: 'sync' })
onBeforeUnmount(cancel)
async function lookup() {
  const session = available.value
  if (!session || task.value) return
  if (!remaining.value.length) skipped.value.clear()
  const list = remaining.value.slice(0, 10)
  const controller = task.value = new AbortController()
  async function worker() {
    while (list.length && !controller.signal.aborted) {
      const entry = list.shift()!
      try {
        const title = await session!.client.readDavTitle(session!, entry, controller.signal)
        if (!controller.signal.aborted) titles.remember(entry, title)
      } catch (error) {
        if (controller.signal.aborted) return
        skipped.value.add(entry.name)
        directory.handleFailure(session!, error)
      }
    }
  }
  try { await Promise.all([worker(), worker()]) }
  finally { if (task.value === controller) cancel() }
}
</script>

<template>
  <div v-if="unknown.length || task" class="lookup" role="status">
    <span>{{ skipped.size ? skipped.size + ' 份未能读取' : '已查文件名和已知标题' }}</span>
    <button v-if="task" type="button" @click="cancel">停止读取</button>
    <button v-else type="button" :disabled="!available" aria-label="读取远端标题"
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
