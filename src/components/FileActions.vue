<script setup lang="ts">
import { nextTick } from 'vue'
import { Ellipsis } from '@lucide/vue'
import { useFloatingPanel } from '../composables/useFloatingPanel'

defineProps<{ name: string; disabled?: boolean }>()
const { id, trigger, panel, open, native, close } = useFloatingPanel('end')
function move(key: string) {
  const buttons = Array.from(panel.value?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? [])
  if (!buttons.length) return
  const current = buttons.findIndex(item => item === document.activeElement)
  const next = key === 'Home' ? 0 : key === 'End' ? buttons.length - 1 : current + (key === 'ArrowUp' ? -1 : 1)
  buttons.at(next % buttons.length)?.focus()
}
async function toggle() {
  open.value = !open.value
  await nextTick()
  if (open.value) move('Home')
}
</script>

<template>
  <button ref="trigger" type="button" class="more" aria-label="更多操作" :aria-description="name"
    :aria-expanded="open" :aria-controls="open ? id : undefined" aria-haspopup="dialog" :disabled="disabled"
    title="更多操作" @click="toggle" @keydown.down.prevent="toggle">
    <Ellipsis :size="17" aria-hidden="true" />
  </button>
  <div v-if="open" :id="id" ref="panel" class="file-actions" role="dialog" :aria-label="name + '的操作'"
    :popover="native ? 'auto' : undefined" @click="close(true)" @keydown.esc.stop.prevent="close(true)"
    @keydown.down.prevent="move('ArrowDown')" @keydown.up.prevent="move('ArrowUp')"
    @keydown.home.prevent="move('Home')" @keydown.end.prevent="move('End')">
    <slot />
  </div>
</template>

<style scoped>
.more, .file-actions :slotted(button) {
  display: flex; align-items: center; gap: 9px; cursor: pointer; background: transparent;
  color: var(--text-secondary); border: 0; font: 500 12.5px var(--font-sans); border-radius: 7px;
}
.more { justify-content: center; width: 32px; height: 32px; padding: 0; }
.more:disabled, .file-actions :slotted(button:disabled) { opacity: .5; cursor: default; }
.more:enabled:hover, .more[aria-expanded=true], .file-actions :slotted(button:hover:enabled) { background: var(--surface-hover); color: var(--primary-strong); }
.file-actions {
  position: fixed; inset: auto; z-index: 100; padding: 5px; margin: 0; width: 154px;
  border: 1px solid var(--border); border-radius: 11px; background: var(--surface);
  box-shadow: 0 9px 29px #17204221, 0 1px 4px #1720420c;
}
.file-actions :slotted(button) { width: 100%; justify-content: flex-start; padding: 7px 10px; min-height: 34px; }
.file-actions :slotted(button:focus-visible) { outline-offset: -2px; }
.file-actions :slotted(button.danger) { color: #b82942; }
.file-actions :slotted(button.danger:hover:enabled) { background: #fff0f3; color: #a71b34; }
.file-actions :slotted(hr) { border: none; border-top: 1px solid var(--border); margin: 4px; }
</style>
