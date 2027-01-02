import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { isSmallEdit } from '../utils/editorInteraction'
import { createRasterBlob, loadSvgImage, resolveBackgroundColor } from '../utils/exportDiagram'
import type { DocumentSettings } from '../utils/workDocuments'
import { renderMermaidDiagram, type RenderedMermaidDiagram } from './useMermaidRenderer'

// Keep decoded images reusable while the document list or detail view is open.
const previews = new Map<string, { url: string; users: number }>()
function borrowImage({ svg, dimensions }: RenderedMermaidDiagram, color: string, signal: AbortSignal) {
  const key = color + '\0' + svg
  const image = previews.get(key) ?? { url: URL.createObjectURL(createRasterBlob(svg, dimensions, color)), users: 0 }
  if (image.users === 0) previews.set(key, image)
  image.users++
  signal.addEventListener('abort', () => {
    if (--image.users) return
    previews.delete(key)
    URL.revokeObjectURL(image.url)
  }, { once: true })
  return image.url
}

export function usePreviewImages(source: () => string, settings: () => Omit<DocumentSettings, 'pngScale' | 'pngPadding'>,
  diagrams = (code: string) => [code], done?: (valid: boolean) => void, live = false) {
  const images = shallowRef<string[]>([])
  const error = ref('')
  // Example drafts and local text conversion keep the previous image. Its
  // displayed URL outlives a cancelled render, but never the document.
  let displayed: AbortController | undefined
  function clear() {
    displayed?.abort()
    displayed = undefined
    images.value = []
  }
  if (live) onScopeDispose(() => displayed?.abort())
  watch([source, () => settings().theme, () => settings().layout, () => settings().nodeSizing, () => settings().background],
    async ([code, theme, layout, sizing, background], [previous], cleanup) => {
      const typing = isSmallEdit(previous, code)
      if (!live || !typing) clear()
      error.value = ''
      const controller = new AbortController()
      const { signal } = controller
      const urls: string[] = []
      cleanup(() => { if (controller !== displayed) controller.abort() })
      if (typing) await new Promise(resolve => setTimeout(resolve, 120))
      if (signal.aborted) return
      try {
        for (const text of diagrams(code)) {
          const diagram = await renderMermaidDiagram(text, theme, layout, sizing, { priority: 'thumbnail', signal })
          if (signal.aborted) return
          urls.push(borrowImage(diagram, resolveBackgroundColor(background, theme), signal))
        }
        if (live) {
          // Don't revoke the visible image until the replacement is loaded.
          if (displayed) await Promise.all(urls.map((url, i) => url === images.value[i] ? undefined : loadSvgImage(url)))
          if (signal.aborted) return
          displayed?.abort()
          displayed = controller
        }
        images.value = urls
      } catch (e) {
        if (signal.aborted) return
        controller.abort()
        clear()
        error.value = (e as Error).message || '暂时无法预览'
      }
      done?.(!!images.value.length)
    }, { immediate: true })
  return { images, image: computed(() => images.value[0]), error }
}
