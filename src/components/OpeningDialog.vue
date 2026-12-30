<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { AlertCircle, LoaderCircle } from '@lucide/vue'

defineProps<{ failed: boolean }>()
defineEmits<{ close: [] }>()
const modal = ref<HTMLDialogElement>()
onMounted(() => modal.value?.showModal())
onBeforeUnmount(() => modal.value?.close())
</script>

<template>
  <dialog ref="modal" class="opening" aria-labelledby="opening-state" @cancel.prevent="$emit('close')" @keydown.stop>
    <span id="opening-state" role="status">
      <template v-if="failed"><AlertCircle :size="18" />未能打开，请检查网络后重试。</template>
      <template v-else><LoaderCircle :size="18" />正在打开…</template>
    </span>
    <button class="button button--secondary" @click="$emit('close')">{{ failed ? '关闭' : '取消' }}</button>
  </dialog>
</template>

<style scoped>
.opening[open], span { display: flex; align-items: center; gap: 10px; }
.opening { padding: 18px 22px; gap: 32px; border: var(--line); border-radius: 16px; color: var(--text-primary); font: 600 14px var(--font-sans); }
.opening svg { color: var(--primary-strong); }
@media (prefers-reduced-motion: no-preference) {
  .opening, .opening::backdrop { animation: appear 100ms 100ms backwards; }
  @keyframes appear { from { opacity: 0; } }
}
</style>
