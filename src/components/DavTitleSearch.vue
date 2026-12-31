<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import type { DavSync } from '../composables/useDavSync'

const props = defineProps<{ sync: DavSync; search?: HTMLInputElement }>()
const { titles, directory } = props.sync
const { available } = directory
const { unknown } = titles
const task = shallowRef<AbortController>()
const action = ref<HTMLButtonElement>()
const skipped = reactive(new Set<string>())
const remaining = computed(() => skipped.size ? unknown.value.filter(item => !skipped.has(item.name)) : unknown.value)
function cancel() {
  if (!task.value) return
  if (document.activeElement === action.value && (!available.value || !unknown.value.length))
    props.search?.focus({ preventScroll: true })
  task.value.abort()
  task.value = undefined
}
// A failure from either worker can pause the entire directory. Stop before
// another queued GET can start, including while the device is going offline.
watch([available, directory.entries], () => { cancel(); skipped.clear() }, { flush: 'sync' })
onBeforeUnmount(cancel)
async function lookup() {
  const session = available.value
  if (!session || task.value) return
  if (!remaining.value.length) skipped.clear()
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
        skipped.add(entry.name)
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
    <span v-if="!available">连接恢复后可继续读取标题</span>
    <span v-else-if="task">正在读取远端标题…</span>
    <span v-else>{{ remaining.length ? remaining.length + ' 份标题未读' : '' }} {{ skipped.size ? skipped.size + ' 份未能读取' : '' }}</span>
    <button ref="action" type="button" :disabled="!available" :aria-label="task ? '停止读取' : '读取远端标题'"
      :title="task ? '停止读取' : '仅读取本目录中的文档以匹配标题，每批最多 10 份，不会导入或修改文件'" @click="task ? cancel() : lookup()">
      {{ task ? '停止读取' : remaining.length ? '读取标题 · ' + Math.min(10, remaining.length) + ' 份' : '重试' }}
    </button>
  </div>
</template>

<style scoped>
.lookup { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 12px; color: var(--text-muted); font: 12px var(--font-sans); background: var(--surface-soft); }
.lookup button { padding: 4px 7px; border-radius: 6px; border: none; background: #eeefff; color: var(--primary-strong); font: inherit; cursor: pointer; }
.lookup button:disabled { opacity: .6; cursor: default; }
</style>
