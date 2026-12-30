import { defineComponent, h, nextTick, onMounted, ref, shallowRef, type Component } from 'vue'
import OpeningDialog from '../components/OpeningDialog.vue'

export function useModal() {
  const dialog = shallowRef<HTMLDialogElement>()
  onMounted(() => dialog.value?.showModal())
  return dialog
}

// Acquire the modal immediately so Esc can dismiss a tool even on a slow first
// load. A late response fills only its own instance and caches the component.
export function lazyDialog<T extends Component>(load: () => Promise<{ default: T }>) {
  let cached: T | undefined
  return defineComponent((_, { attrs, slots }) => {
    const tool = shallowRef<T | undefined>(cached)
    const failed = ref(false)
    if (!cached) load().then(module => { tool.value = cached = module.default }, () => { failed.value = true })
    return () => tool.value ? h(tool.value, attrs, slots)
      : h(OpeningDialog, { failed: failed.value, onClose: (attrs.onClose ?? attrs.onCancel) as () => void })
  }, { inheritAttrs: false }) as unknown as T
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
