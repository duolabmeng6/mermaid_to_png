import { type Ref, ref, useId, watch } from 'vue'

// The panel stays inside its owning dialog / fullscreen element in the DOM.
// Native popovers escape clipping without teleporting into an inert subtree.
export function useFloatingPanel(align: 'start' | 'end' = 'start', anchor?: Ref<HTMLElement | undefined>) {
  const id = useId()
  const trigger = ref<HTMLButtonElement>()
  const panel = ref<HTMLElement>()
  const open = ref(false)
  // Native light-dismiss runs before the trigger click and would reopen the
  // panel on the second press. The outside and focus listeners own dismissal.
  const popover = 'popover' in HTMLElement.prototype && typeof HTMLElement.prototype.showPopover === 'function'
    ? 'manual' as const : undefined

  function close(restoreFocus = false) {
    open.value = false
    if (restoreFocus) trigger.value?.focus({ preventScroll: true })
  }

  watch(open, (visible, _, cleanup) => {
    const button = trigger.value
    const popup = panel.value
    if (!visible || !button || !popup) return
    const reference = anchor?.value ?? button
    if (popover) popup.showPopover()
    const place = () => {
      const rect = reference.getBoundingClientRect()
      const gap = 6
      const margin = 10
      const below = innerHeight - rect.bottom - gap - margin
      const above = rect.top - gap - margin
      popup.style.minWidth = Math.min(rect.width, innerWidth - margin * 2) + 'px'
      popup.style.maxHeight = Math.max(0, above, below) + 'px'
      const { offsetWidth: width, offsetHeight: height } = popup
      const top = below < height && above > below ? rect.top - gap - height : rect.bottom + gap
      const left = align === 'end' ? rect.right - width : rect.left
      popup.style.top = Math.max(margin, top) + 'px'
      popup.style.left = Math.max(margin, Math.min(left, innerWidth - width - margin)) + 'px'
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
    observer.observe(reference)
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
      if (popover && popup.isConnected) popup.hidePopover()
    })
  }, { flush: 'post' })
  return { id, trigger, panel, open, close, popover }
}
