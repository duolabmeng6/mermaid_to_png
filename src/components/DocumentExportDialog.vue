<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ArrowDownToLine, FileJson, ShieldCheck, X } from '@lucide/vue'
import type { SharingOptions } from '../utils/documentSharing'

defineProps<{ title: string; options: SharingOptions }>()
const emit = defineEmits<{ cancel: []; download: [share: boolean] }>()
const dialog = ref<HTMLDialogElement>()
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" class="export-review" aria-labelledby="document-export" @cancel.prevent="emit('cancel')">
    <header>
      <h3 id="document-export">导出可编辑文档</h3>
      <button type="button" aria-label="取消导出" @click="emit('cancel')"><X :size="18" /></button>
    </header>
    <p><strong>{{ title }}</strong></p>
    <p v-if="options.code === null" role="alert" class="warning">
      部分备注或折叠内容无法读取，不能确认是否已移除资料。请先检查源码，或下载包含全部内容的备份。
    </p>
    <p v-else>文档中有 <b>{{ options.notes }} 条节点备注</b> 和 <b>{{ options.links }} 个资料链接</b>。</p>
    <button v-if="options.code !== null" type="button" class="choice share" aria-label="分享可编辑副本" @click="emit('download', true)">
      <ShieldCheck :size="22" />
      <span>分享可编辑副本<small>移除节点备注和资料链接，保留图形、样式和折叠分支。</small></span>
      <ArrowDownToLine :size="17" />
    </button>
    <button type="button" class="choice" aria-label="完整备份" @click="emit('download', false)">
      <FileJson :size="22" />
      <span>完整备份<small>保留当前源码、出图设置以及全部节点资料。</small></span>
      <ArrowDownToLine :size="17" />
    </button>
    <p class="hint">两种方式都下载 JSON 文件。正文、普通注释和折叠内容仍可见，转发前请检查。</p>
  </dialog>
</template>

<style scoped>
dialog { width: min(496px, 92vw); padding: 22px 24px; border: 1px solid var(--border); border-radius: 18px; box-shadow: 0 20px 70px #13204135; color: var(--text-primary); }
header, button { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
h3 { margin: 0; font-size: 18px; }
p, small { color: var(--text-secondary); font-size: 13px; margin: 4px 0; line-height: 1.65; overflow-wrap: anywhere; }
strong { display: block; margin-top: 12px; color: var(--text-primary); font-size: 15px; }
button { padding: 6px; border: 0; color: var(--text-secondary); background: transparent; font: inherit; border-radius: 8px; cursor: pointer; }
button:focus-visible { outline: 2px solid var(--primary); outline-offset: 3px; }
button:hover { background: var(--surface-hover); }
.choice { text-align: left; padding: 14px; border: 1px solid var(--border-strong); border-radius: 12px; width: 100%; margin-top: 12px; font-weight: 600; font-size: 14px; }
.choice span { flex: 1; }
small { display: block; margin: 3px 0 0; font-weight: 400; font-size: 12px; }
.share { border-color: #c6cafd; background: #f5f6ff; color: var(--primary-strong); }
.choice:hover { border-color: var(--primary); }
.warning { color: #97471b; }
.hint { margin: 14px 0 0; font-size: 12px; color: var(--text-muted); }
</style>
