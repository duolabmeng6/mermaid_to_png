<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { ChevronDown, LoaderCircle, Settings, Sparkles } from '@lucide/vue'
import { AI_SETTINGS_KEY, readAiSettings, type AiSettings } from '../utils/aiConnection'
import type { ApplyDiagram, AssistantTarget } from '../utils/aiDiagram'

const AiChat = defineAsyncComponent(() => import('./AiChat.vue'))
const AiSettingsDialog = defineAsyncComponent(() => import('./AiSettings.vue'))
const props = defineProps<{ target: AssistantTarget; apply: ApplyDiagram; busy: boolean; fullscreen: boolean }>()
const emit = defineEmits<{ notice: [message: string] }>()
const settings = shallowRef<AiSettings | null>(null)
const open = ref(false)
const started = ref(false)
const showSettings = ref(false)
const pending = ref(false)
const launcher = ref<HTMLButtonElement>()
const fullWindow = window.matchMedia('(display-mode: fullscreen)')
const browserFullscreen = ref(fullWindow.matches)
const hidden = computed(() => props.fullscreen || browserFullscreen.value)
function syncScreen() { browserFullscreen.value = fullWindow.matches || !!document.fullscreenElement }

function toggle() {
  if (!started.value) {
    settings.value = readAiSettings()
    started.value = true
  }
  open.value = !open.value
}
function close() {
  open.value = false
  launcher.value?.focus({ preventScroll: true })
}
function configure() {
  if (!started.value) settings.value = readAiSettings()
  showSettings.value = true
}
function saved(next: AiSettings | null) {
  settings.value = next
  emit('notice', next ? 'AI 助手设置已保存到本地' : '已清除助手配置')
}
function syncSettings(event: StorageEvent) {
  if (event.key !== AI_SETTINGS_KEY && event.key !== null) return
  if (!started.value && !showSettings.value) return
  settings.value = readAiSettings()
  showSettings.value = false
  emit('notice', '助手设置已在其他标签页更新')
}
function finishSettings() {
  showSettings.value = false
  if (open.value && !hidden.value) nextTick(() => document.querySelector<HTMLTextAreaElement>('#ai-chat textarea')?.focus())
}
onMounted(() => {
  window.addEventListener('storage', syncSettings)
  document.addEventListener('fullscreenchange', syncScreen)
  fullWindow.addEventListener('change', syncScreen)
})
onBeforeUnmount(() => {
  window.removeEventListener('storage', syncSettings)
  document.removeEventListener('fullscreenchange', syncScreen)
  fullWindow.removeEventListener('change', syncScreen)
})
</script>

<template>
  <button v-show="!hidden" type="button" class="history-control" aria-label="系统设置" title="系统设置" @click="configure">
    <Settings :size="16" aria-hidden="true" />
  </button>
  <Teleport to="body">
    <button v-show="!hidden" ref="launcher" type="button" class="ai-launcher" aria-label="AI 助手"
      :title="open ? '收起 AI 助手' : 'AI 助手'" aria-haspopup="dialog" aria-controls="ai-chat"
      :aria-expanded="open && !hidden" @click="toggle">
      <ChevronDown v-if="open" :size="19" aria-hidden="true" />
      <LoaderCircle v-else-if="pending" :size="18" class="spinning" aria-hidden="true" />
      <Sparkles v-else :size="19" :stroke-width="2.1" aria-hidden="true" />
    </button>
    <AiChat v-if="started" :visible="open && !hidden" :target="target" :settings="settings" :busy="busy" :apply="apply"
      @pending="pending = $event" @close="close" @settings="configure" />
    <AiSettingsDialog v-if="showSettings && !hidden" :settings="settings" @close="finishSettings" @saved="saved" />
  </Teleport>
</template>

<style scoped>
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
