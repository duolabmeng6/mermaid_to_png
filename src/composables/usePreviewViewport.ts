import { computed, nextTick, ref, watch } from 'vue'
import type { DiagramDimensions } from '../types/diagram'
import {
  insertionOffset, revealOffset,
  getNextPreviewZoom,
  getScrollAdjustment,
  getZoomAnchor,
} from '../utils/previewNavigation'

type PreviewZoom = 'fit' | number
export interface PreviewPosition { zoom: PreviewZoom; locked: boolean; left: number; top: number; translate: string }

export const PRESET_PREVIEW_ZOOMS = [0.5, 0.75, 1, 1.25]
export function usePreviewViewport(
  props: { canvasOnly?: boolean; preview: { dimensions: DiagramDimensions } | null },
  syncInlineNodeEditorPosition: () => void,
) {
  const previewStage = ref<HTMLElement | null>(null)
  const diagramElement = ref<HTMLElement | null>(null)
  const previewZoom = ref<PreviewZoom>('fit')
  const lockPadding = ref('')
  const locked = computed(() => !!lockPadding.value)

  function viewportPadding(stage: HTMLElement) {
    return Math.round(stage.clientHeight / 2) + 'px ' + Math.round(stage.clientWidth / 2) + 'px'
  }

  async function toggleViewLock() {
    const stage = previewStage.value
    const box = getPaintedDiagramRect()
    if (!stage || !box || !props.preview) return
    cancelPendingZoomAnchor()
    const revision = zoomAnchorRevision
    if (previewZoom.value === 'fit') previewZoom.value = box.width / props.preview.dimensions.width
    // Leave scroll room on both sides so smaller diagrams can stay anchored too.
    lockPadding.value = locked.value ? '' : viewportPadding(stage)
    clearOffset()
    await nextTick()
    const current = getPaintedDiagramRect()
    if (!current || revision !== zoomAnchorRevision) return
    stage.scrollLeft += current.left - box.left
    stage.scrollTop += current.top - box.top
    rememberPreviewPosition()
    syncInlineNodeEditorPosition()
  }

  let zoomAnchorRevision = 0
  let previewScrollPosition = { left: 0, top: 0 }
  const isCustomPreviewZoom = computed(
    () =>
      typeof previewZoom.value === 'number' &&
      !PRESET_PREVIEW_ZOOMS.includes(previewZoom.value),
  )

  const previewZoomPercent = computed(() =>
    typeof previewZoom.value === 'number' ? Math.round(previewZoom.value * 100) : 0,
  )

  const diagramStyle = computed(() => {
    if (!props.preview) return
    const cap = props.canvasOnly ? 1.25 : 1
    if (previewZoom.value === 'fit') return {
      maxWidth: `${props.preview.dimensions.width * cap}px`,
      maxHeight: `${props.preview.dimensions.height * cap}px`,
    }

    return {
      width: `${Math.max(1, props.preview.dimensions.width * previewZoom.value)}px`,
      height: `${Math.max(1, props.preview.dimensions.height * previewZoom.value)}px`,
    }
  })

  // Pin the measured height across edits. Clearing this inherited value
  // restyles the entire SVG. Only a new fit limit needs a fresh first frame.
  watch([diagramElement, () => diagramStyle.value?.maxHeight], ([element, limit], _, cleanup) => {
    if (!element || !limit) return
    element.style.removeProperty('--fit-height')
    const observer = new ResizeObserver(([entry]) => {
      element.style.setProperty('--fit-height', entry.contentRect.height + 'px')
      syncInlineNodeEditorPosition()
    })
    observer.observe(element)
    cleanup(() => observer.disconnect())
  }, { flush: 'post' })

  function updatePreviewZoom(value: PreviewZoom, searchTarget?: Element) {
    if (value === 'fit') {
      lockPadding.value = ''
      cancelPendingZoomAnchor()
      previewZoom.value = 'fit'
      void nextTick().then(resetPreviewPosition)
      return
    }

    const stage = previewStage.value
    if (!stage) {
      previewZoom.value = value
      return
    }

    const rect = stage.getBoundingClientRect()
    void setPreviewZoomAt(value, rect.left + rect.width / 2, rect.top + rect.height / 2, searchTarget)
  }

  function resetPreviewPosition() {
    clearOffset()
    const padding = locked.value && diagramElement.value?.parentElement
    const style = padding && getComputedStyle(padding)
    previewScrollPosition = style ? { left: parseFloat(style.paddingLeft) - 32, top: parseFloat(style.paddingTop) - 32 }
      : { left: 0, top: 0 }
    previewStage.value?.scrollTo({ ...previewScrollPosition, behavior: 'auto' })
  }

  function rememberPreviewPosition() {
    const stage = previewStage.value
    if (!stage) return
    previewScrollPosition = { left: stage.scrollLeft, top: stage.scrollTop }
  }

  function snapshotViewport(): PreviewPosition {
    rememberPreviewPosition()
    return { ...previewScrollPosition, zoom:previewZoom.value, locked:locked.value, translate:diagramElement.value?.style.translate || '' }
  }

  async function restoreViewport(view?: PreviewPosition) {
    cancelPendingZoomAnchor()
    const stage = previewStage.value
    if (!stage) return
    previewZoom.value = view?.zoom ?? 'fit'
    lockPadding.value = view?.locked ? viewportPadding(stage) : ''
    const element = diagramElement.value
    if (element) element.style.translate = view?.translate || ''
    await nextTick()
    if (element !== diagramElement.value) return
    stage.scrollTo({ left:view?.left ?? 0, top:view?.top ?? 0, behavior:'instant' })
    rememberPreviewPosition()
  }

  function restorePreviewPosition() {
    if (previewZoom.value !== 'fit') previewStage.value?.scrollTo(previewScrollPosition)
  }

  function getPaintedDiagramRect() {
    const element = diagramElement.value
    const dimensions = props.preview?.dimensions
    if (!element || !dimensions || dimensions.width <= 0 || dimensions.height <= 0) return null

    const box = element.getBoundingClientRect()
    const scale = Math.min(box.width / dimensions.width, box.height / dimensions.height)
    const width = dimensions.width * scale
    const height = dimensions.height * scale

    return {
      left: box.left + (box.width - width) / 2,
      top: box.top + (box.height - height) / 2,
      width,
      height,
    }
  }

  async function setPreviewZoomAt(nextZoom: number, clientX: number, clientY: number, searchTarget?: Element) {
    const stage = previewStage.value
    const oldRect = getPaintedDiagramRect()
    if (!stage || !oldRect) {
      previewZoom.value = nextZoom
      return
    }

    // Menu zoom keeps a located match in view. Wheel zoom always follows the pointer.
    const focus = searchTarget?.getBoundingClientRect()
    const anchor = focus ? getZoomAnchor(oldRect, focus.left + focus.width / 2, focus.top + focus.height / 2)
      : getZoomAnchor(oldRect, clientX, clientY)
    const currentRevision = ++zoomAnchorRevision
    clearOffset()
    previewZoom.value = nextZoom
    await nextTick()
    if (currentRevision !== zoomAnchorRevision) return

    const newRect = getPaintedDiagramRect()
    if (!newRect) return

    const adjustment = getScrollAdjustment(newRect, anchor, clientX, clientY)
    stage.scrollLeft += adjustment.left
    stage.scrollTop += adjustment.top
    rememberPreviewPosition()
    syncInlineNodeEditorPosition()
  }

  function handlePreviewWheel(event: WheelEvent) {
    if (!event.ctrlKey || !props.preview) return

    const paintedRect = getPaintedDiagramRect()
    const stage = previewStage.value
    if (!paintedRect || !stage) return

    event.preventDefault()
    const currentZoom =
      typeof previewZoom.value === 'number'
        ? previewZoom.value
        : paintedRect.width / props.preview.dimensions.width
    const nextZoom = getNextPreviewZoom(
      currentZoom,
      event.deltaY,
      event.deltaMode,
      stage.clientHeight,
    )
    if (nextZoom === currentZoom) return

    void setPreviewZoomAt(nextZoom, event.clientX, event.clientY)
  }

  function cancelPendingZoomAnchor() {
    zoomAnchorRevision += 1
  }

  function clearOffset() {
    diagramElement.value?.style.removeProperty('translate')
  }

  watch(previewStage, (stage, _, cleanup) => {
    if (!stage) return
    const observer = new ResizeObserver(() => {
      if (locked.value) lockPadding.value = viewportPadding(stage)
      clearOffset()
      syncInlineNodeEditorPosition()
    })
    observer.observe(stage)
    cleanup(() => observer.disconnect())
  })

  function alignAfterInsert(before: DOMRect, node: Element, children: Element[] = []) {
    const stage = previewStage.value
    const diagram = diagramElement.value
    if (!stage || !diagram) return
    const box = diagram.getBoundingClientRect()
    const after = node.getBoundingClientRect()
    const dx = before.left - after.left + (before.width - after.width) / 2
    const dy = before.top - after.top + (before.height - after.height) / 2
    const viewport = diagram.parentElement!
    const style = getComputedStyle(viewport)
    const x = insertionOffset(dx, stage.clientWidth - 2 * parseFloat(style.paddingLeft), box.width)
    const y = insertionOffset(dy, stage.clientHeight - 2 * parseFloat(style.paddingTop), box.height)
    diagram.style.translate = `${x}px ${y}px`
    if (stage.scrollWidth > stage.clientWidth) stage.scrollLeft -= dx
    if (stage.scrollHeight > stage.clientHeight) stage.scrollTop -= dy
    if (children.length && previewZoom.value !== 'fit') {
      const bounds = stage.getBoundingClientRect()
      const anchor = node.getBoundingClientRect()
      // Keep both new outcomes together. If even the two children cannot
      // fit at the user's zoom, reveal the first rather than the gap between.
      const fields = children.map(child => child.getBoundingClientRect())
      const offset = (size: number, start: 'left' | 'top', end: 'right' | 'bottom', minimum: number) => {
        let low = Math.min(...fields.map(field => field[start]))
        let high = Math.max(...fields.map(field => field[end]))
        if (high - low > size - 12) {
          low = fields[0][start]
          high = fields[0][end]
        }
        return revealOffset(size, anchor[start] - bounds[start], anchor[end] - bounds[start],
          (low + high) / 2 - bounds[start], Math.max(minimum, high - low))
      }
      stage.scrollLeft += offset(stage.clientWidth, 'left', 'right', 80)
      stage.scrollTop += offset(stage.clientHeight, 'top', 'bottom', 32)
    }
    rememberPreviewPosition()
  }
  return {
    locked, lockPadding, toggleViewLock, previewStage, diagramElement, previewZoom, isCustomPreviewZoom, previewZoomPercent,
    getPaintedDiagramRect, diagramStyle, updatePreviewZoom, resetPreviewPosition, rememberPreviewPosition,
    snapshotViewport, restoreViewport, restorePreviewPosition, handlePreviewWheel, cancelPendingZoomAnchor, alignAfterInsert, clearOffset,
  }
}
