<script setup lang="ts">
import { computed, shallowRef, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { ChevronDown, LoaderCircle, Sparkles } from '@lucide/vue'
import type { AiSettings } from '../utils/aiConnection'
import type { ApplyDiagram, AssistantTarget } from '../utils/aiDiagram'

const AiChat = shallowRef<typeof import('./AiChat.vue')['default']>()
const failed = ref(false)
let loading = false
let idle: number | undefined
async function prepareChat() {
  if (AiChat.value || loading) return
  loading = true
  failed.value = false
  try {
    AiChat.value = (await import('./AiChat.vue')).default
  } catch {
    failed.value = true
  } finally {
    loading = false
  }
}
const props = defineProps<{
  target: AssistantTarget; apply: ApplyDiagram; busy: boolean; fullscreen: boolean; settings: AiSettings | null
}>()
const emit = defineEmits<{ settings: [] }>()
const open = ref(false)
const started = ref(false)
const pending = ref(false)
const launcher = ref<HTMLButtonElement>()
const fullWindow = window.matchMedia('(display-mode: fullscreen)')
const browserFullscreen = ref(fullWindow.matches)
const hidden = computed(() => props.fullscreen || browserFullscreen.value)
function syncScreen() { browserFullscreen.value = fullWindow.matches || !!document.fullscreenElement }

function toggle() {
  if (!open.value) void prepareChat()
  started.value = true
  open.value = !open.value
}
function close() {
  open.value = false
  launcher.value?.focus({ preventScroll: true })
}
function focusChat() {
  if (open.value && !hidden.value) nextTick(() => document.querySelector<HTMLTextAreaElement>('#ai-chat textarea')?.focus())
}
function show() {
  if (hidden.value) return
  if (open.value) focusChat()
  else toggle()
}
defineExpose({ focusChat, show })
onMounted(() => {
  idle = window.requestIdleCallback?.(prepareChat)
  document.addEventListener('fullscreenchange', syncScreen)
  fullWindow.addEventListener('change', syncScreen)
})
onBeforeUnmount(() => {
  if (idle !== undefined) window.cancelIdleCallback(idle)
  document.removeEventListener('fullscreenchange', syncScreen)
  fullWindow.removeEventListener('change', syncScreen)
})
</script>

<template>
  <Teleport to="body">
    <button v-show="!hidden" ref="launcher" type="button" class="ai-launcher" aria-label="AI 助手"
      :title="open ? '收起 AI 助手' : 'AI 助手'" aria-haspopup="dialog" aria-controls="ai-chat"
      :aria-expanded="open && !hidden" @pointerenter="prepareChat" @focus="prepareChat" @click="toggle" @keydown.esc="close">
      <ChevronDown v-if="open" :size="19" aria-hidden="true" />
      <LoaderCircle v-else-if="pending" :size="18" class="spinning" aria-hidden="true" />
      <Sparkles v-else :size="19" :stroke-width="2.1" aria-hidden="true" />
    </button>
    <div v-if="open && !hidden && !AiChat" class="ai-loading" role="status">
      <button v-if="failed" type="button" @click="prepareChat">加载失败，点击重试</button>
      <template v-else><LoaderCircle :size="16" class="spinning" />正在打开 AI 助手…</template>
    </div>
    <AiChat v-if="started && AiChat" :visible="open && !hidden" :target="target" :settings="settings" :busy="busy" :apply="apply"
      @pending="pending = $event" @close="close" @settings="emit('settings')" />
  </Teleport>
</template>

<style scoped>
.ai-loading {
  position: fixed; z-index: 60; left: 20px; bottom: 62px;
  display: flex; align-items: center; gap: 8px; padding: 12px 16px;
  background: white; border: 1px solid var(--border); border-radius: 12px;
  box-shadow: 0 4px 20px #20265218; font-size: 13px;
}
.ai-launcher {
  position: fixed; z-index: 60; left: 20px; bottom: 16px;
  display: grid; place-items: center; padding: 0; width: 34px; height: 34px;
  border: 1px solid #6663df; border-radius: 11px; color: #fff;
  background: linear-gradient(135deg, #8679ff, #514ce4 75%);
  box-shadow: 0 3px 10px #4c4de138, inset 0 1px 1px #ffffff38;
  cursor: pointer; transition: translate .16s, box-shadow .16s;
}
.ai-launcher:hover { translate: 0 -1px; box-shadow: 0 5px 14px #4c4de153; }
.ai-launcher:active { translate: 0 0; }
</style>
