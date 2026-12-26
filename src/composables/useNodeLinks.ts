import { computed, inject, ref, watch, type Ref } from 'vue'
import { workDocumentsKey } from './useWorkDocuments'
import { chartLinks, linkTarget } from '../utils/documentLinks'

// Paint only the interactive canvas. Exports always start with the original
// rendered SVG and cannot inherit these local references.
function badge(group: SVGGElement, open: () => void) {
  const ns = 'http://www.w3.org/2000/svg'
  const box = group.getBBox()
  const mark = document.createElementNS(ns, 'g')
  mark.setAttribute('aria-hidden','true')
  mark.style.cursor = 'pointer'
  const activate = (event: MouseEvent) => !event.ctrlKey && !event.metaKey && !event.shiftKey && event.button === 0
  mark.addEventListener('pointerdown',event => { if (activate(event)) event.stopPropagation() })
  mark.addEventListener('click',event => {
    if (!activate(event)) return
    event.stopPropagation()
    open()
  })
  mark.setAttribute('transform','translate(' + (box.x+box.width-8) + ' ' + (box.y+8) + ')')
  mark.setAttribute('data-document-link','')
  const dot = document.createElementNS(ns,'circle')
  dot.setAttribute('r', '8')
  dot.style.cssText = 'fill:#5146d9!important;stroke:#fff!important;stroke-width:1px!important'
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d','M-4 4L3 -3M-2 -3H3V2')
  path.style.cssText = 'fill:none!important;stroke:white!important;stroke-width:1.6px!important;stroke-linecap:round'
  mark.append(dot,path)
  group.appendChild(mark)
  return mark
}

export function useNodeLinks(props: { activeDiagramCode: string; activeDiagramIndex: number },
  nodes: Ref<Map<string,{ element: SVGGElement }>>, open: (id: string) => void) {
  const docs = inject(workDocumentsKey)!
  const editingLink = ref('')
  const links = computed(() => chartLinks(docs.active.value,props.activeDiagramIndex,props.activeDiagramCode))
  const destination = (id: string) => {
    const link = links.value.get(id)
    return link && linkTarget(docs.findDocument(link.target),link)
  }
  watch([() => props.activeDiagramCode, () => props.activeDiagramIndex], () => { editingLink.value = '' })
  watch([nodes,links], ([items,records], _, cleanup) => {
    const marks: SVGGElement[] = []
    for (const id of records.keys()) {
      const node = items.get(id)
      if (node) marks.push(badge(node.element,() => open(id)))
    }
    cleanup(() => marks.forEach(mark => mark.remove()))
  }, { flush: 'post' })
  return { links, destination, editingLink }
}
