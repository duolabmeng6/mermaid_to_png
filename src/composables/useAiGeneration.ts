import { useLatestRequest } from './useLatestRequest'
import { computed, inject, ref, watch, type InjectionKey, type Ref } from 'vue'
import { needsApiKey, type AiSettings } from '../utils/aiSettings'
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
  const { pending, cancel: stop, run } = useLatestRequest(false)
  const error = ref('')
  const ready = computed(() => {
    const item = settings.value
    return item?.model && (item.apiKey || !needsApiKey(item.base)) ? item : null
  })
  const host = computed(() => ready.value && new URL(ready.value.base).host)
  async function request(task: (settings: AiSettings, signal: AbortSignal) => Promise<void>) {
    const config = ready.value
    if (!config || pending.value) return
    error.value = ''
    await run(true, signal => task(config, signal), cause => {
      error.value = cause instanceof Error ? cause.message : '生成失败，请重试。'
    })
  }
  watch([settings, () => target.value.version], () => {
    if (!pending.value) return
    stop()
    error.value = '原稿或服务已变化，已停止生成，请重新核对。'
  })
  return { ...tools, pending, error, ready, host, stop, request }
}
