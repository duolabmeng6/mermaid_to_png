import { defineComponent, h, nextTick, ref, shallowRef, type Component } from 'vue'
import { canPrepare } from '../utils/editorInteraction'
import OpeningDialog from '../components/OpeningDialog.vue'

// Acquire the modal immediately so Esc can dismiss a tool even on a slow first
// load. A late response fills only its own instance and caches the component.
export function lazyDialog<T extends Component>(load: () => Promise<{ default: T }>) {
  let cached: T | undefined
  // The original preload waits for the stylesheet too. A second import can
  // resolve earlier and open an unstyled dialog while that link is pending.
  let pending: Promise<T> | undefined
  const resolve = () => pending ??= load().then(module => cached = module.default).finally(() => { pending = undefined })
  const view = defineComponent((_, { attrs, slots }) => {
    const tool = shallowRef<T | undefined>(cached)
    const failed = ref(false)
    if (!cached) resolve().then(component => { tool.value = component }, () => { failed.value = true })
    return () => tool.value ? h(tool.value, attrs, slots)
      : h(OpeningDialog, { failed: failed.value, onClose: (attrs.onClose ?? attrs.onCancel) as () => void })
  }, { inheritAttrs: false }) as unknown as T
  return Object.assign(view, {
    prepare() {
      if (!cached && canPrepare()) resolve().catch(() => {})
    },
  })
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
