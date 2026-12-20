import { ref, useId, watch } from 'vue'

// The panel stays inside its owning dialog / fullscreen element in the DOM.
// Native popovers escape clipping without teleporting into an inert subtree.
export function useFloatingPanel(align: 'start' | 'end' = 'start') {
  const id = useId()
  const trigger = ref<HTMLButtonElement>()
  const panel = ref<HTMLElement>()
  const open = ref(false)
  const native = typeof HTMLElement.prototype.showPopover === 'function'

  function close(restoreFocus = false) {
    open.value = false
    if (restoreFocus) trigger.value?.focus({ preventScroll: true })
  }

  watch(open, (visible, _, cleanup) => {
    const button = trigger.value
    const popup = panel.value
    if (!visible || !button || !popup) return
    if (native) popup.showPopover()
    const place = () => {
      const rect = button.getBoundingClientRect()
      const gap = 6
      const margin = 10
      const below = innerHeight - rect.bottom - gap - margin
      const above = rect.top - gap - margin
      popup.style.minWidth = Math.min(rect.width, innerWidth - margin * 2) + 'px'
      popup.style.maxHeight = Math.max(0, above, below) + 'px'
      const top = below < popup.offsetHeight && above > below
        ? rect.top - gap - popup.offsetHeight : rect.bottom + gap
      popup.style.top = Math.max(margin, top) + 'px'
      const left = align === 'end' ? rect.right - popup.offsetWidth : rect.left
      popup.style.left = Math.max(margin, Math.min(left, innerWidth - popup.offsetWidth - margin)) + 'px'
    }
    function outside(event: Event) {
      if (!event.composedPath().some(item => item === button || item === popup)) close()
    }
    const scroll = (event: Event) => {
      if (event.target === document || (event.target instanceof Element && event.target.contains(button))) place()
    }
    function toggle(event: ToggleEvent) {
      if (event.newState === 'closed') close()
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(button)
    observer.observe(popup)
    const controller = new AbortController()
    const { signal } = controller
    window.addEventListener('resize', place, { signal })
    window.addEventListener('scroll', scroll, { capture: true, signal })
    document.addEventListener('pointerdown', outside, { capture: true, signal })
    document.addEventListener('focusin', outside, { signal })
    document.addEventListener('fullscreenchange', () => close(), { signal })
    popup.addEventListener('beforetoggle', toggle, { signal })
    cleanup(() => {
      observer.disconnect()
      controller.abort()
      if (native && popup.isConnected) popup.hidePopover()
    })
  }, { flush: 'post' })
  return { id, trigger, panel, open, close, native }
}
