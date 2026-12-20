<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { Cloud, HardDrive, LoaderCircle } from '@lucide/vue'
import type { WorkDocument } from '../utils/workDocuments'
import type { WorkDocuments } from '../composables/useWorkDocuments'
import type { DavSync, RestoreCheck } from '../composables/useDavSync'
import DavSyncDialog from './DavSyncDialog.vue'

const props = defineProps<{ doc: WorkDocument; documents: WorkDocuments; sync: DavSync }>()
defineEmits<{ settings: [] }>()
const { busy, connection, canRequest } = props.sync
const matched = computed(() => !!connection.value && props.doc.restoreHint?.account === connection.value.account)
const review = shallowRef<RestoreCheck>()
const error = ref('')
const detail = computed(() => {
  if (error.value) return error.value
  if (!connection.value) return '连接原 WebDAV 账号和目录后可核对文件。'
  if (!matched.value) return '当前账号或目录与原关联不符。'
  if (!canRequest.value) return '请联网并等待重新连接。'
  return props.doc.restoreHint?.name
})
watch(connection, () => { review.value = undefined; error.value = '' })
async function check() {
  error.value = ''
  try { review.value = await props.sync.inspectRestore(props.doc.id) }
  catch (e) { if (matched.value) error.value = e instanceof Error ? e.message : '核对失败，请重试。' }
}
async function keepLocal() {
  const hint = props.doc.restoreHint
  if (hint && !await props.documents.resolveRestored(props.doc.id, hint)) error.value = '暂时无法保存，请检查当前文档。'
}
</script>

<template>
  <aside class="restore-notice" aria-label="恢复后的同步状态">
    <HardDrive :size="16" />
    <strong>已恢复到本地，尚未继续同步</strong>
    <span role="status" :class="{ error }" :title="detail">{{ detail }}</span>
    <button type="button" :disabled="busy" @click="keepLocal">仅保留本地</button>
    <button v-if="matched" class="review" type="button" :disabled="busy || !canRequest" @click="check">
      <LoaderCircle v-if="busy" class="spinning" :size="14" /><Cloud v-else :size="14" />核对原云端文件
    </button>
    <button v-else class="review" type="button" @click="$emit('settings')">打开 WebDAV 设置</button>
  </aside>
  <DavSyncDialog v-if="review" :review="review" :documents="documents" :sync="sync" action="relink"
    @close="review = undefined; sync.afterDialogClose()" />
</template>

<style scoped>
.restore-notice { display: flex; align-items: center; flex: none; margin: 10px 12px 0; padding: 7px 12px; gap: 10px; border-radius: 10px; border: 1px solid #dadffc; background: #f8f9ff; color: var(--text-secondary); font: 13px var(--font-sans); }
strong { color: var(--text-primary); }
span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-muted); }
.error { color: #a34a25; }
button { border: 0; background: transparent; color: var(--text-secondary); font: inherit; font-weight: 550; border-radius: 7px; cursor: pointer; padding: 7px 12px; }
.review { display: flex; gap: 6px; align-items: center; color: var(--primary-strong); background: #eaeaff; }
button:hover:enabled { background: #e0e4ff; }
button:disabled { opacity: .65; cursor: default; }
</style>
