<script setup lang="ts">
import { useId, useTemplateRef } from 'vue'
import { RotateCcw } from '@lucide/vue'
import { downloadBase } from '../utils/exportNames'

const id = useId()
const input = useTemplateRef<HTMLInputElement>('field')
const name = defineModel<string>({ required: true })
defineProps<{ suggestion: string; extension: 'png' | 'svg' }>()
</script>

<template>
  <div class="file-label"><label :for="id">文件名</label>
    <span class="file-base" :title="downloadBase(name, suggestion) + '.' + extension">
      <input ref="field" :id="id" v-model="name" aria-label="图片文件名" maxlength="220" :placeholder="suggestion"
        @blur="name = downloadBase(name, suggestion)" />
      <span v-if="!name.trimEnd().toLowerCase().endsWith('.' + extension)">.{{ extension }}</span>
      <button v-if="name !== suggestion" type="button" class="icon-action" aria-label="恢复默认文件名" :title="'恢复为「' + suggestion + '」'"
        @pointerdown.prevent @click="input?.focus(); name = suggestion"><RotateCcw :size="15" /></button>
    </span>
  </div>
</template>

<style scoped>
.file-label { display: grid; gap: 6px; color: var(--text-secondary); font: 13px var(--font-sans); }
.file-base { display: flex; align-items: center; gap: 5px; border: var(--line-strong); border-radius: 8px; padding: 0 9px; color: var(--text-muted); }
.file-base:focus-within { border-color: #888af0; box-shadow: 0 0 0 3px #e7e8fd; }
input { min-width: 0; width: 100%; border: 0; padding: 9px 0; font: inherit; color: var(--text-primary); outline: none; }
button { margin-right: -6px; }
</style>
