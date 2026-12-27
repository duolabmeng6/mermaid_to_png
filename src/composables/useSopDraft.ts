import { computed, inject, onBeforeUnmount, reactive, ref, shallowRef } from 'vue'
import { workDocumentsKey } from './useWorkDocuments'
import { diagramRef } from '../utils/documentLinks'
import { extractMermaidBlocks } from '../utils/extractMermaidBlocks'
import type { Sop } from '../utils/flowSop'
import { draftForDiagram, makeSopDraft, restoreSopDraft } from '../utils/sopDraft'

export function useSopDraft(initial: Sop, index: number) {
  const documents = inject(workDocumentsKey)!
  const { id, code, sopDrafts } = documents.active.value!
  const blocks = extractMermaidBlocks(code)
  const page = blocks[index] && diagramRef(blocks, index)
  const draft = shallowRef(draftForDiagram(sopDrafts, blocks, index))
  const doc = reactive(structuredClone(initial))
  const waiting = ref(!!draft.value)
  const confirming = ref(false)
  const skipped = ref(0)
  const dirty = ref(false)
  const error = ref(false)
  const writing = ref(false)
  let timer = 0
  let queue = Promise.resolve(true)

  // Serialize the last keystroke and a simultaneous close under the same
  // document lock. A different tab's draft must never be overwritten.
  function flush(discard = false) {
    clearTimeout(timer)
    queue = queue.then(async () => {
      if (!dirty.value && !discard) return !error.value
      writing.value = true
      dirty.value = false
      if (!page) throw new Error('无法定位当前图表')
      const next = !discard ? makeSopDraft(doc, initial, page) : undefined
      if (next || draft.value) {
        if (!await documents.updateSopDraft(id, code, index, draft.value?.id, next)) throw new Error('草稿未能保存')
        draft.value = next
      }
      error.value = false
      if (discard) {
        Object.assign(doc, structuredClone(initial))
        skipped.value = 0
        waiting.value = confirming.value = false
      }
      return true
    }).catch(() => {
      error.value = true
      dirty.value = !discard
      return false
    }).finally(() => { writing.value = false })
    return queue
  }
  function changed(event: Event) {
    if (waiting.value || (event.target as HTMLInputElement).type === 'checkbox') return
    confirming.value = false
    dirty.value = true
    clearTimeout(timer)
    timer = window.setTimeout(() => { void flush() }, 500)
  }
  function restore() {
    if (!draft.value) return
    const restored = restoreSopDraft(initial, draft.value)
    Object.assign(doc, restored.doc)
    skipped.value = restored.skipped
    waiting.value = confirming.value = false
  }
  onBeforeUnmount(() => { clearTimeout(timer) })
  return { doc, draft, waiting, confirming, skipped, dirty: computed(() => dirty.value || writing.value), error, changed, restore, flush }
}
