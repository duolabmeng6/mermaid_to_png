<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { AlertCircle, ChevronLeft, ChevronRight, RotateCw, X } from '@lucide/vue'
import type { BatchReport } from '../utils/exportNames'

const props = defineProps<{ report: BatchReport; current: boolean; busy: boolean }>()
defineEmits<{ locate: [index: number]; retry: []; dismiss: [] }>()
const index = ref(0)
const count = computed(() => props.report.failures.length)
const item = computed(() => props.report.failures[index.value])
watch(() => props.report, () => { index.value = 0 })
</script>

<template>
  <div class="batch-notice" aria-label="未导出的图表">
    <template v-if="current">
      <AlertCircle :size="15" />
      <span role="status" :title="item.message">{{ count }} 张未导出{{ item.title ? ' · ' + item.title : '' }}</span>
      <template v-if="count > 1">
        <button type="button" aria-label="上一个失败项" :disabled="busy" @click="index = (index + count - 1) % count"><ChevronLeft :size="14" /></button>
        {{ index + 1 }} / {{ count }}
        <button type="button" aria-label="下一个失败项" :disabled="busy" @click="index = (index + 1) % count"><ChevronRight :size="14" /></button>
      </template>
      <button type="button" class="locate" :disabled="busy" @click="$emit('locate', index)">定位第 {{ item.index + 1 }} 张</button>
      <button type="button" :disabled="busy" @click="$emit('retry')"><RotateCw :size="13" />只重导失败项</button>
    </template>
    <span v-else role="status">图块数量、顺序或标题已变化。请重新导出全部 ZIP。</span>
    <button type="button" aria-label="关闭导出提示" :disabled="busy" @click="$emit('dismiss')"><X :size="14" /></button>
  </div>
</template>

<style scoped>
.batch-notice { display: flex; align-items: center; flex: none; gap: 6px; padding: 5px 10px; background: #fff7ed; border-bottom: 1px solid #ffe1b6; font: 12px var(--font-sans); color: #924318; }
span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button { padding: 6px; display: flex; gap: 5px; align-items: center; cursor: pointer; color: inherit; font: 600 12px var(--font-sans); border: none; border-radius: 7px; background: transparent; }
.locate { background: white; box-shadow: inset 0 0 0 1px #fadab0; }
button:hover:enabled { background: #ffe9cc; }
button:disabled { opacity: .5; cursor: default; }
</style>
