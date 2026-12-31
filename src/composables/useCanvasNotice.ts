import { coveredArea, diagramBounds, type Rect } from '../utils/toolbarGap'
import { watch, type Ref, type WatchSource } from 'vue'

export function trackStage(stage: HTMLElement, measure: () => void, ...overlays: (Element | null)[]) {
  const observer = new ResizeObserver(measure)
  for (const el of [stage, stage.parentElement?.querySelector('.map'), ...overlays]) if (el) observer.observe(el)
  stage.addEventListener('scroll', measure, { passive: true })
  return () => { observer.disconnect(); stage.removeEventListener('scroll', measure) }
}

// The keys live inside the canvas. A toast can also use the space over the
// source pane and must stay in the top layer in fullscreen.
export function useCanvasNotice(target: Ref<HTMLElement | undefined>, scene: WatchSource, kind: 'keys' | 'toast' | 'map') {
  watch([target, scene], ([notice, active], _, cleanup) => {
    const panel = notice?.closest('.preview-panel')
    const stage = panel?.querySelector<HTMLElement>('.preview-stage')
    if (!notice || !stage || !panel) return
    const fixed = kind === 'toast'
    const anchor = kind === 'map' && active instanceof Element ? active : null
    if (kind === 'map' && !anchor) {
      notice.style.removeProperty('inset')
      return
    }
    const place = () => {
      const w = notice.offsetWidth, h = notice.offsetHeight
      if (!w || !h || (fixed && notice.style.inset && notice.matches(':hover, :focus-within'))) return
      const view = stage.getBoundingClientRect()
      const left = fixed ? 66 : view.left + 12
      const right = fixed ? innerWidth - w - 22 : view.left + stage.clientWidth - w - 12
      const top = view.top + 10
      const bottom = (fixed ? innerHeight - 20 : view.top + stage.clientHeight - 10) - h
      const overlays = [...panel.querySelectorAll('.inline-node-editor, .edge-inline-editor, .node-quick, .map, #inline-keys')]
        .filter(el => el !== notice).map(el => el.getBoundingClientRect())
      // The map stays put unless it covers the active step or its tools.
      // Avoid walking a large graph on each pan with the map open.
      const controls = anchor ? [anchor.getBoundingClientRect()] : overlays
      const nodes = anchor ? overlays : diagramBounds(stage.querySelector('.diagram > svg'))
      const corners = fixed || anchor ? [[right, bottom], [left, bottom], [right, top], [left, top]]
        : [[left, top], [right, top], [left, bottom], [right, bottom]]
      const best = corners.map(([x, y]) => {
        const cover = (r: Rect) => coveredArea(r, x, y, w, h)
        const cost = nodes.reduce((sum, r) => sum + cover(r), 0) +
          controls.reduce((sum, r) => sum + cover(r) * 1000, 0)
        return { x, y, cost }
      }).reduce((a, b) => b.cost < a.cost ? b : a)
      const origin = fixed ? null : notice.offsetParent?.getBoundingClientRect()
      notice.style.inset = (best.y - (origin?.top ?? 0)) + 'px auto auto ' + (best.x - (origin?.left ?? 0)) + 'px'
    }
    const stop = trackStage(stage, place, notice, stage.querySelector('.diagram'), anchor)
    // A new selection, inline editor or minimap can appear while undo is visible.
    const changes = new MutationObserver(place)
    if (fixed) {
      for (const owner of [panel, stage, stage.parentElement]) {
        if (owner) changes.observe(owner, { childList: true })
      }
    }
    cleanup(() => { changes.disconnect(); stop() })
  }, { flush: 'post' })
}
