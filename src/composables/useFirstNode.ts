import { nextTick, ref } from 'vue'
import { insertFlowchartNode } from '../utils/editFlowchartNode'
import { updateMindmapNodeLabel } from '../utils/editMindmapNode'
import { isComposingKey } from '../utils/editorInteraction'

type Kind = 'flow' | 'mind'

export function useFirstNode(start: (source: string, id: string) => void, reset: () => void) {
  const kind = ref<Kind>()
  const label = ref('')
  const input = ref<HTMLInputElement>()
  let trigger: HTMLElement

  function begin(event: MouseEvent, type: Kind) {
    trigger = event.currentTarget as HTMLElement
    kind.value = type
    nextTick(() => input.value?.focus())
  }
  function cancel() {
    kind.value = undefined
    label.value = ''
    reset()
    nextTick(() => trigger.focus())
  }
  function create() {
    const name = label.value.trim()
    if (!name) return
    if (kind.value === 'mind') {
      const source = updateMindmapNodeLabel('mindmap\n  root((中心主题))', 0, name)
      if (source) start(source, 'node_0')
    } else {
      const first = insertFlowchartNode('flowchart TD', 'rectangle', name)
      if (first) start(first.source, first.nodeId)
    }
  }
  function keydown(event: KeyboardEvent) {
    if (isComposingKey(event)) return
    if (event.key === 'Escape') { event.preventDefault(); cancel() }
    else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault()
      if (!event.repeat) create()
    }
  }
  return { kind, label, input, begin, cancel, create, keydown }
}
