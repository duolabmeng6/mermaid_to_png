import { computed, inject, onBeforeUnmount, ref, watch, type InjectionKey, type Ref } from 'vue'
import { needsApiKey, type AiSettings } from '../utils/aiConnection'
import type { ApplyDiagram, AssistantTarget } from '../utils/aiDiagram'

export const aiToolsKey: InjectionKey<{
  settings: Readonly<Ref<AiSettings | null>>
  target: Readonly<Ref<AssistantTarget>>
  screenshot: (file?: File) => void
  apply: ApplyDiagram
  configure: () => void
}> = Symbol('aiTools')

// Short, explicitly submitted tasks stay independent of the chat transcript.
export function useAiGeneration() {
  const tools = inject(aiToolsKey)!
  const { settings, target } = tools
  const pending = ref(false)
  const error = ref('')
  const ready = computed(() => {
    const item = settings.value
    return item?.model && (item.apiKey || !needsApiKey(item.base)) ? item : null
  })
  const host = computed(() => ready.value && new URL(ready.value.base).host)
  let active: AbortController | undefined
  function stop() {
    active?.abort()
    active = undefined
    pending.value = false
  }
  async function request(task: (settings: AiSettings, signal: AbortSignal) => Promise<void>) {
    if (!ready.value || pending.value) return
    error.value = ''
    pending.value = true
    const controller = active = new AbortController()
    try {
      await task(ready.value, controller.signal)
    } catch (e) {
      if (!controller.signal.aborted) error.value = e instanceof Error ? e.message : '生成失败，请重试。'
    } finally {
      if (active === controller) {
        active = undefined
        pending.value = false
      }
    }
  }
  watch([settings, () => target.value.version], () => {
    if (!pending.value) return
    stop()
    error.value = '原稿或服务已变化，已停止生成，请重新核对。'
  })
  onBeforeUnmount(stop)
  return { ...tools, pending, error, ready, host, stop, request }
}
