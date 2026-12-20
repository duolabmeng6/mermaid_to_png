<script setup lang="ts">
import { CircleAlert, Cloud, CloudCheck, CloudOff, CloudUpload, HardDrive, LoaderCircle, Split } from '@lucide/vue'
import type { StorageState } from '../composables/useDavSync'

defineProps<{ state: StorageState; compact?: boolean }>()
const icons = {
  local: HardDrive, linked: Cloud, synced: CloudCheck, pending: CloudUpload,
  working: LoaderCircle, paused: CloudOff, conflict: Split, error: CircleAlert,
}
</script>

<template>
  <span class="storage" :class="[state.kind, { compact }]">
    <component :is="icons[state.kind]" :size="compact ? 13 : 16" aria-hidden="true" />
    {{ compact && state.kind === 'local' ? '仅本地' : state.title }}
  </span>
</template>

<style scoped>
.storage {
  display: inline-flex; align-items: center; gap: 5px; min-width: 0; white-space: nowrap;
  color: var(--text-secondary); font: 500 12px/1.5 var(--font-sans);
}
.compact { padding: 3px 8px; border-radius: 6px; background: var(--tint, var(--surface-hover)); font-size: 11.5px; }
.working, .linked { color: #4846c5; --tint: #efefff; }
.synced { color: #087556; --tint: #e9f8f1; }
.pending, .paused { color: #94520a; --tint: #fff5e6; }
.error, .conflict { color: #af2642; --tint: #fff0f2; }
@media (prefers-reduced-motion: no-preference) {
  .working svg { animation: rotate 1.4s linear infinite; }
}
@keyframes rotate { to { transform: rotate(360deg); } }
</style>
