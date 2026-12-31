import { defineComponent, h, nextTick, ref, shallowRef, type Component, type Ref } from 'vue'
import { canPrepare } from '../utils/editorInteraction'
import OpeningDialog from '../components/OpeningDialog.vue'

// Keep the first request through stylesheet load. A second import can resolve
// before the original stylesheet, causing an unstyled first frame.
export function lazyTool<T extends Component>(load: Loader<T>) {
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

type Loader<T extends Component> = () => Promise<{ default: T }>

// Esc dismisses a dialog while loading. Inline panels leave the rest of the
// workspace usable, and can retry in place when the network comes back.
function lazyView<T extends Component>(load: Loader<T>, label?: string, panel?: Ref) {
  const { tool, failed, open, prepare } = lazyTool(load)
  const view = defineComponent((_, { attrs, slots }) => {
    const trigger = label && document.activeElement
    function retry() {
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true })
      void open()
    }
    void open()
    return () => {
      if (tool.value) return h(tool.value, panel ? { ...attrs, ref: panel } : attrs, slots)
      if (!label) return h(OpeningDialog, { failed: failed.value, onClose: (attrs.onClose ?? attrs.onCancel) as () => void })
      return h('div', { class: 'panel-loading', role: failed.value ? 'alert' : 'status' }, failed.value
        ? [label + '加载失败，请检查网络。', h('button', { type: 'button', class: 'button button--secondary', onClick: retry }, '重试')]
        : '正在加载' + label + '…')
    }
  }, { inheritAttrs: false }) as unknown as T
  return Object.assign(view, { prepare })
}

export const lazyPanel = <T extends Component>(label: string, load: Loader<T>, panel?: Ref) => lazyView(load, label, panel)
export const lazyDialog = <T extends Component>(load: Loader<T>) => lazyView(load)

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
