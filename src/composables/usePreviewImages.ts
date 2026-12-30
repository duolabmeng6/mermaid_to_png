import { computed, ref, shallowRef, watch } from 'vue'
import { isSmallEdit } from '../utils/editorInteraction'
import { createSvgBlob, resolveBackgroundColor } from '../utils/exportDiagram'
import type { DocumentSettings } from '../utils/workDocuments'
import { renderMermaidDiagram } from './useMermaidRenderer'

// Keep decoded images reusable while the document list or detail view is open.
const previews = new Map<string, { url: string; users: number }>()
function borrowImage(svg: string, color: string, signal: AbortSignal) {
  const key = color + '\0' + svg
  const image = previews.get(key) ?? { url: URL.createObjectURL(createSvgBlob(svg, color)), users: 0 }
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
  diagrams = (code: string) => [code], done?: (valid: boolean) => void) {
  const images = shallowRef<string[]>([])
  const error = ref('')
  watch([source, () => settings().theme, () => settings().layout, () => settings().nodeSizing, () => settings().background],
    async ([code, theme, layout, sizing, background], [previous], cleanup) => {
      images.value = []
      error.value = ''
      const controller = new AbortController()
      const { signal } = controller
      const urls: string[] = []
      cleanup(() => controller.abort())
      if (isSmallEdit(previous, code)) await new Promise(resolve => setTimeout(resolve, 120))
      if (signal.aborted) return
      try {
        for (const text of diagrams(code)) {
          const { svg } = await renderMermaidDiagram(text, theme, layout, sizing, { priority: 'thumbnail', signal })
          if (signal.aborted) return
          urls.push(borrowImage(svg, resolveBackgroundColor(background, theme), signal))
        }
        images.value = urls
      } catch (e) {
        if (signal.aborted) return
        controller.abort()
        error.value = (e as Error).message || '暂时无法预览'
      }
      done?.(!!images.value.length)
    }, { immediate: true })
  return { images, image: computed(() => images.value[0]), error }
}
