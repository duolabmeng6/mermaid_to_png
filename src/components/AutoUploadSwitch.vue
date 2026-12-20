<script setup lang="ts">
const { label = '自动上传' } = defineProps<{ enabled: boolean; disabled: boolean; label?: string }>()
defineEmits<{ change: [enabled: boolean] }>()
</script>

<template>
  <button type="button" class="automatic" role="switch" :aria-label="label"
    :aria-checked="enabled" :aria-disabled="disabled || undefined" @click="!disabled && $emit('change', !enabled)">
    <span>{{ label }}<small><slot /></small></span>
    <span class="track" aria-hidden="true"></span>
  </button>
</template>

<style scoped>
.automatic { width: 100%; justify-content: space-between; text-align: left; font-weight: 600; color: var(--text-primary); }
.automatic[aria-disabled=true] { cursor: not-allowed; opacity: .55; }
small { display: block; margin-top: 3px; font: 400 12px/1.6 var(--font-sans); color: var(--text-muted); white-space: normal; }
.track { flex: none; width: 35px; padding: 3px; border-radius: 12px; background: #8b96ad; }
.track::before { display: block; content: ''; width: 14px; height: 14px; border-radius: 50%; background: white; box-shadow: 0 1px 4px #18274424; }
[aria-checked=true] .track { background: var(--primary-strong); }
[aria-checked=true] .track::before { transform: translateX(15px); }
@media (prefers-reduced-motion: no-preference) {
  .track::before { transition: transform .15s ease; }
}
</style>
