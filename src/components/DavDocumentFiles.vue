<script setup lang="ts">
import { computed } from 'vue'
import { Download, FileJson, FileText } from '@lucide/vue'
import { MARKDOWN_EXTENSION } from '../utils/davMarkdown'
import { DOCUMENT_EXTENSION } from '../utils/libraryFile'

const props = defineProps<{ stem: string; downloadable?: boolean; disabled?: boolean }>()
const emit = defineEmits<{ download: [config: boolean] }>()
const stem = computed(() => props.stem.trim() || '文件名')
const files = [
  { icon: FileText, extension: MARKDOWN_EXTENSION, label: 'Markdown 正文', action: '下载 Markdown', config: false },
  { icon: FileJson, extension: DOCUMENT_EXTENSION, label: '标题和出图设置', action: '下载配置', config: true },
]
</script>

<template>
  <div class="dav-files" role="group" aria-label="文档文件">
    <div v-for="file in files" :key="file.extension" class="file">
      <component :is="file.icon" :size="16" :class="{ config: file.config }" aria-hidden="true" />
      <span class="filename" :title="stem + file.extension" dir="ltr"><bdi>{{ stem }}</bdi>{{ file.extension }}</span>
      <button v-if="downloadable" type="button" :disabled="disabled" :aria-label="file.action" :title="file.action"
        @click="emit('download', file.config)"><Download :size="14" />下载</button>
      <span v-else class="label">{{ file.label }}</span>
    </div>
  </div>
</template>

<style scoped>
.dav-files { min-width: 0; border-radius: 10px; padding: 2px 12px; background: var(--surface-soft); }
.file { display: flex; align-items: center; gap: 9px; min-height: 37px; font-size: 13px; }
.file + .file { border-top: 1px solid var(--border); }
.file > svg { color: #1185aa; flex: none; }
.file > svg.config { color: var(--primary-strong); }
.filename { display: flex; flex: 1; min-width: 0; white-space: nowrap; color: var(--text-secondary); }
bdi { overflow: hidden; text-overflow: ellipsis; color: var(--text-primary); font-weight: 550; }
.label { flex: none; color: var(--text-muted); font-size: 12px; }
button { display: inline-flex; align-items: center; gap: 5px; padding: 5px 7px; font: inherit; font-weight: 550;
  color: var(--primary-strong); background: transparent; border: none; border-radius: 6px; cursor: pointer; }
button:hover { background: #e7e8ff; }
button:disabled { cursor: default; opacity: .5; }
</style>
