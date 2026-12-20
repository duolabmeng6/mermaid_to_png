<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { Check, Copy } from '@lucide/vue'

const props = defineProps<{ address: string; compact?: boolean }>()
const field = ref<HTMLTextAreaElement>()
const feedback = ref<'copied' | 'manual'>()
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ C' : 'Ctrl + C'
let timer: number | undefined

function reset() {
  window.clearTimeout(timer)
  feedback.value = undefined
}
watch(() => props.address, reset)
onBeforeUnmount(reset)

async function copy() {
  const address = props.address
  reset()
  try {
    await navigator.clipboard.writeText(address)
    if (!field.value || address !== props.address) return
    feedback.value = 'copied'
    timer = window.setTimeout(reset, 2000)
  } catch {
    if (!field.value?.getClientRects().length || address !== props.address) return
    field.value.focus()
    field.value.select()
    feedback.value = 'manual'
  }
}
</script>

<template>
  <div class="dav-address" :class="{ compact }">
    <div class="address-row">
      <textarea ref="field" rows="1" readonly spellcheck="false" dir="ltr" aria-label="WebDAV 文件夹地址"
        :value="address" :title="address" @focus="field?.select()" @mouseup.left.prevent @click="field?.select()"
        @blur="feedback === 'manual' && reset()"></textarea>
      <button type="button" aria-label="复制地址" title="复制 WebDAV 地址" :class="{ copied: feedback === 'copied' }" @click="copy">
        <Check v-if="feedback === 'copied'" :size="15" /><Copy v-else :size="15" />
        <span v-if="!compact">{{ feedback === 'copied' ? '已复制' : '复制地址' }}</span>
      </button>
    </div>
    <div role="status" :class="feedback === 'manual' ? 'hint' : 'visually-hidden'">
      <template v-if="feedback === 'manual'">地址已选中，按 {{ shortcut }} 复制。</template>
      <template v-else-if="feedback === 'copied'">WebDAV 地址已复制</template>
    </div>
  </div>
</template>

<style scoped>
.dav-address { position: relative; }
.address-row {
  display: flex; align-items: center; gap: 8px; padding: 4px 4px 4px 12px;
  background: var(--surface); border: 1px solid var(--border-strong); border-radius: 10px;
}
.address-row:has(textarea:focus) { border-color: var(--primary); box-shadow: 0 0 0 3px #5865ff1a; }
.address-row textarea {
  flex: 1; min-width: 0; padding: 0; border: none; background: transparent; color: var(--text-primary);
  font: 13px/18px ui-monospace, "SFMono-Regular", Consolas, monospace; resize: none;
  field-sizing: content; max-height: 72px; word-break: break-all; outline: none; box-shadow: none;
}
button {
  display: flex; align-items: center; justify-content: center; gap: 6px; flex: none;
  width: 96px; height: 32px; padding: 0; border: 0; border-radius: 7px; cursor: pointer;
  background: #eeefff; color: var(--primary-strong); font: 600 12.5px var(--font-sans);
}
button:hover { background: #e0e3ff; }
button.copied { background: #def6ec; color: #087556; }
.hint {
  position: absolute; bottom: calc(100% + 6px); right: 0; pointer-events: none;
  padding: 5px 10px; color: white; background: var(--text-primary); border-radius: 7px;
  font: 12px/1.5 var(--font-sans); box-shadow: 0 3px 10px #17223b1a;
}
.hint::after {
  content: ''; position: absolute; right: 47px; top: 100%; border: 5px solid transparent;
  border-top-color: var(--text-primary);
}
.compact { margin-bottom: 12px; }
.compact .address-row { padding: 3px 4px 3px 9px; background: var(--surface-soft); }
.compact textarea { font: 12px/18px var(--font-sans); max-height: 54px; }
.compact button { width: 28px; height: 28px; }
.compact .hint::after { right: 14px; }
</style>
