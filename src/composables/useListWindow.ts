import { computed, ref, watch } from 'vue'

// Keep the scrollable height of the full list. Rows on either side of the
// viewport stay mounted so keyboard navigation can move into the next row.
export function useListWindow<T>(items: () => T[], height: number) {
  const list = ref<HTMLElement>()
  const offset = ref(0)
  const capacity = ref(10)
  const buffer = 6
  const start = computed(() => Math.max(0, Math.min(offset.value - buffer, items().length - capacity.value - 2 * buffer)))
  const rows = computed(() => items().slice(start.value, start.value + capacity.value + 2 * buffer))
  const padding = computed(() => ({
    '--row-height': height + 'px',
    '--list-height': items().length * height + 'px',
    '--before': start.value * height + 'px',
    '--after': (items().length - start.value - rows.value.length) * height + 'px',
  }))

  function update() {
    offset.value = Math.floor((list.value?.scrollTop ?? 0) / height)
  }
  function reset() {
    if (list.value) list.value.scrollTop = 0
    offset.value = 0
  }
  function reveal(index: number, stickyHeader = 0) {
    const el = list.value
    if (!el || index < 0 || index >= items().length) return
    const top = index * height
    const bottom = top + height + stickyHeader
    if (top < el.scrollTop) el.scrollTop = top
    else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight
    update()
  }
  watch(list, (el, _, cleanup) => {
    update()
    if (!el) return
    el.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(([entry]) => {
      // A newly opened dialog can report zero before its first layout. Avoid
      // forcing another layout inside the observer and keep the initial rows.
      if (entry.contentRect.height > 0) capacity.value = Math.ceil(entry.contentRect.height / height)
    })
    observer.observe(el)
    cleanup(() => {
      observer.disconnect()
      el.removeEventListener('scroll', update)
    })
  }, { flush: 'post' })
  const visible = (index: number) => index >= offset.value && index <= offset.value + capacity.value
  return { list, rows, padding, start, reset, reveal, visible, capacity }
}
