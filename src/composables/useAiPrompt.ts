import { onScopeDispose, readonly, shallowRef } from 'vue'
import { AI_PROMPT_KEY, readSystemPrompt, saveSystemPrompt } from '../utils/aiPrompt'

// Chat and settings may be mounted independently. Keep the current tab and other
// tabs in sync without rewriting the model's tab-bound credential revision.
const current = shallowRef('')

export function useAiPrompt() {
  function refresh(event?: StorageEvent) {
    if (!event || event.key === AI_PROMPT_KEY || event.key === null) current.value = readSystemPrompt()
  }
  refresh()
  window.addEventListener('storage', refresh)
  onScopeDispose(() => window.removeEventListener('storage', refresh))

  function save(text: string) {
    saveSystemPrompt(text)
    current.value = text
  }
  return { systemPrompt: readonly(current), save, refresh }
}
