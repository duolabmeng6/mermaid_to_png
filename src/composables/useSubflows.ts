import { computed, nextTick, shallowRef, watch, type Ref } from 'vue'
import type { useWorkDocuments } from './useWorkDocuments'
import type { PreviewPosition } from './usePreviewViewport'
import { diagramRef, linkTarget, type DocumentLink } from '../utils/documentLinks'
import { extractMermaidBlocks } from '../utils/extractMermaidBlocks'

type Location = Pick<DocumentLink, 'target' | 'page'>
export interface SubflowStop extends Location {
  link: string
  label: string
  canvas: boolean
  position?: PreviewPosition
}
interface Preview {
  saveInlineNodeLabel(restoreFocus: boolean): boolean
  snapshotViewport(): PreviewPosition
  restoreVisit(stop?: SubflowStop, first?: boolean): void
}

// The trail is a per-tab trip, never part of the document or its undo stack.
// Returning via a cycle (A → B → A) unwinds rather than adding a duplicate.
export function useSubflows(docs: ReturnType<typeof useWorkDocuments>, index: Ref<number>, canvas: Ref<boolean>,
  sourceOnly: Ref<boolean>, preview: Ref<Preview | null>, warn: (message: string) => void) {
  const trail = shallowRef<SubflowStop[]>([])
  // Document writes are serialized. Once a page is visible its links can
  // enqueue the next visit, even before the preceding write acknowledges.
  const opening = shallowRef<{ visible: boolean }>()
  const busy = computed(() => !!opening.value)
  const here = computed(() => docs.library.value.activeId)
  const resolve = (where: Location) => linkTarget(docs.findDocument(where.target),where)
  const steps = computed(() => trail.value.map(stop => {
    const page = resolve(stop)
    return { title: page?.title ?? '上级图表已移除', label: stop.label, available: !!page }
  }))
  function dismiss() { trail.value = [] }
  watch(here, () => { if (!opening.value || opening.value.visible) dismiss() }, { flush:'sync' })

  async function visit(where: Location, link?: DocumentLink, first = false) {
    if (opening.value && (!opening.value.visible || !link)) return
    if (preview.value?.saveInlineNodeLabel(false) === false) return
    const origin = docs.active.value
    const to = resolve(where)
    if (!origin || !to) return warn('暂时无法打开，请检查目标文档或从回收站恢复。')
    const earlier = trail.value.findIndex(stop => stop.target === where.target && resolve(stop)?.index === to.index)
    if (earlier < 0 && !link) return
    const from = earlier < 0 && link ? {
      target:origin.id, page:diagramRef(extractMermaidBlocks(origin.code),index.value), link:link.id, label:link.label,
      canvas:canvas.value, position:preview.value?.snapshotViewport(),
    } : undefined
    const request = { visible: false }
    opening.value = request
    try {
      // The document is visible before IndexedDB and Web Locks acknowledge it.
      // Publish its chart and trail in that same Vue update.
      const ok = await docs.openPage(where, targetIndex => {
        const stop = trail.value[earlier]
        trail.value = from ? [...trail.value, from] : trail.value.slice(0, earlier)
        index.value = targetIndex
        sourceOnly.value = false
        if (stop) canvas.value = stop.canvas
        request.visible = true
        void nextTick(() => preview.value?.restoreVisit(stop, first))
      })
      if (!ok || (opening.value === request && here.value !== where.target)) warn('未能切换图表，请检查文档是否变更或本地保存是否成功。')
    } finally {
      if (opening.value === request) opening.value = undefined
    }
  }
  return {
    steps, busy, dismiss,
    follow: (link: DocumentLink, first?: boolean) => visit(link,link,first),
    back: (n: number) => trail.value[n] && visit(trail.value[n]),
  }
}
