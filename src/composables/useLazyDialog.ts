import { nextTick, ref, shallowRef } from 'vue'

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
