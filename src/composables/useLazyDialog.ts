import { defineComponent, h, nextTick, ref, shallowRef, type Component } from 'vue'
import { canPrepare } from '../utils/editorInteraction'
import OpeningDialog from '../components/OpeningDialog.vue'

// Keep the first request through stylesheet load. A second import can resolve
// before the original stylesheet, causing an unstyled first frame.
export function lazyTool<T extends Component>(load: () => Promise<{ default: T }>) {
  const tool = shallowRef<T>()
  const failed = ref(false)
  let pending = false
  async function open() {
    if (tool.value || pending) return
    pending = true
    failed.value = false
    try { tool.value = (await load()).default }
    catch { failed.value = true }
    finally { pending = false }
  }
  function prepare() {
    if (canPrepare()) void open()
  }
  return { tool, failed, open, prepare }
}

// Esc dismisses the placeholder even while a slow import is in flight.
export function lazyDialog<T extends Component>(load: () => Promise<{ default: T }>) {
  const { tool, failed, open, prepare } = lazyTool(load)
  const view = defineComponent((_, { attrs, slots }) => {
    void open()
    return () => tool.value ? h(tool.value, attrs, slots)
      : h(OpeningDialog, { failed: failed.value, onClose: (attrs.onClose ?? attrs.onCancel) as () => void })
  }, { inheritAttrs: false }) as unknown as T
  return Object.assign(view, { prepare })
}

/** Mount controls before showModal so native focus and Escape work on first use. */
export function useLazyDialog(afterClose?: () => void, keepMounted = false) {
  const dialog = shallowRef<HTMLDialogElement>()
  const mounted = ref(false)

  async function show(ready?: () => boolean) {
    mounted.value = true
    await nextTick()
    if (dialog.value?.open) return
    if (ready && !ready()) mounted.value = false
    else dialog.value?.showModal()
  }

  function closed() {
    // A queued close event can arrive after the dialog has reopened.
    if (dialog.value?.open) return
    if (!keepMounted) mounted.value = false
    afterClose?.()
  }
  return { dialog, mounted, show, closed }
}
