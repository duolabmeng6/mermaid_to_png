import { computed, ref, shallowRef, watch } from 'vue'
import { isSmallEdit } from '../utils/editorInteraction'
import { createSvgBlob, resolveBackgroundColor } from '../utils/exportDiagram'
import type { DocumentSettings } from '../utils/workDocuments'
import { renderMermaidDiagram } from './useMermaidRenderer'

// Static previews share cached SVG bytes. Each image is isolated in its own blob.
export function usePreviewImages(source: () => string, settings: () => DocumentSettings,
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
      cleanup(() => {
        controller.abort()
        urls.forEach(url => URL.revokeObjectURL(url))
      })
      if (isSmallEdit(previous, code)) await new Promise(resolve => setTimeout(resolve, 120))
      if (signal.aborted) return
      try {
        for (const text of diagrams(code)) {
          const { svg } = await renderMermaidDiagram(text, theme, layout, sizing, { priority: 'thumbnail', signal })
          if (signal.aborted) return
          urls.push(URL.createObjectURL(createSvgBlob(svg, resolveBackgroundColor(background, theme))))
        }
        images.value = urls
      } catch (e) {
        if (signal.aborted) return
        error.value = (e as Error).message || '暂时无法预览'
      }
      done?.(!!images.value.length)
    }, { immediate: true })
  return { images, image: computed(() => images.value[0]), error }
}
