import { onBeforeUnmount, onMounted } from 'vue'

/** One signal per mount. Stop global listeners before releasing the UI they reference. */
export function useMountedEvents(bind: (options: { signal: AbortSignal }) => void | (() => void)) {
  const controller = new AbortController()
  let dispose: ReturnType<typeof bind>
  onMounted(() => { dispose = bind({ signal: controller.signal }) })
  onBeforeUnmount(() => {
    controller.abort()
    dispose?.()
  })
}
