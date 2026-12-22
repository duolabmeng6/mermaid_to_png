import { watch, type Ref, type WatchSource } from 'vue'

// The keys live inside the canvas. A toast can also use the space over the
// source pane and must stay in the top layer in fullscreen.
export function useCanvasNotice(target: Ref<HTMLElement | undefined>, scene: WatchSource, kind: 'keys' | 'toast') {
  watch([target, scene], ([notice], _, cleanup) => {
    const panel = notice?.closest('.preview-panel')
    const stage = panel?.querySelector<HTMLElement>('.preview-stage')
    if (!notice || !stage || !panel) return
    const fixed = kind === 'toast'
    const place = () => {
      const w = notice.offsetWidth, h = notice.offsetHeight
      if (!w || !h || (fixed && notice.style.inset && notice.matches(':hover, :focus-within'))) return
      const view = stage.getBoundingClientRect()
      const left = fixed ? 66 : view.left + 12
      const right = fixed ? innerWidth - w - 22 : view.left + stage.clientWidth - w - 12
      const top = view.top + 10
      const bottom = (fixed ? innerHeight - 20 : view.top + stage.clientHeight - 10) - h
      const controls = [...panel.querySelectorAll('.inline-node-editor, .edge-inline-editor, .node-quick, .map, #inline-keys')]
        .filter(el => el !== notice).map(el => el.getBoundingClientRect())
      const nodes = [...stage.querySelectorAll('g.is-node-editable, g.edgeLabel')].map(el => el.getBoundingClientRect())
      const corners = fixed ? [[right, bottom], [left, bottom], [right, top], [left, top]]
        : [[left, top], [right, top], [left, bottom], [right, bottom]]
      const best = corners.map(([x, y]) => {
        const cover = (r: DOMRect) => Math.max(0, Math.min(x+w+6, r.right) - Math.max(x-6, r.left)) *
          Math.max(0, Math.min(y+h+6, r.bottom) - Math.max(y-6, r.top))
        const cost = nodes.reduce((sum, r) => sum + cover(r), 0) +
          controls.reduce((sum, r) => sum + cover(r) * 1000, 0)
        return { x, y, cost }
      }).reduce((a, b) => b.cost < a.cost ? b : a)
      const origin = fixed ? null : notice.offsetParent?.getBoundingClientRect()
      notice.style.inset = (best.y - (origin?.top ?? 0)) + 'px auto auto ' + (best.x - (origin?.left ?? 0)) + 'px'
    }
    const observer = new ResizeObserver(place)
    observer.observe(notice)
    observer.observe(stage)
    const diagram = stage.querySelector('.diagram')
    if (diagram) observer.observe(diagram)
    // A new selection, inline editor or minimap can appear while undo is visible.
    const changes = new MutationObserver(place)
    if (fixed) {
      for (const owner of [panel, stage, stage.parentElement]) {
        if (owner) changes.observe(owner, { childList: true })
      }
    }
    stage.addEventListener('scroll', place, { passive: true })
    cleanup(() => {
      changes.disconnect()
      observer.disconnect()
      stage.removeEventListener('scroll', place)
    })
  }, { flush: 'post' })
}
