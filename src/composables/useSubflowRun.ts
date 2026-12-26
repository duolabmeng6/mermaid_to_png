import { computed, inject, ref, shallowRef, watch, type Ref } from 'vue'
import { workDocumentsKey } from './useWorkDocuments'
import { renderMermaidDiagram, type RenderedMermaidDiagram } from './useMermaidRenderer'
import { chartLinks, linkTarget } from '../utils/documentLinks'
import { isFlowchartSource } from '../utils/editFlowchartNode'

export interface RunPage {
  diagram: number
  title: string
  source: string
  image: RenderedMermaidDiagram
  owner?: string
  parents?: string[]
}

// Rehearse inside the modal without changing the active editor, resetting a
// parent's path or writing a child's saved scenarios into its parent.
export function useSubflowRun(page: RunPage, node: Readonly<Ref<string | undefined>>, steps: Readonly<Ref<string[]>>) {
  const documents = inject(workDocumentsKey)!
  const owner = page.owner || documents.library.value.activeId
  const parents = [...(page.parents || []), JSON.stringify([owner,page.diagram])]
  const links = computed(() => chartLinks(documents.findDocument(owner),page.diagram,page.source))
  const linked = computed(() => {
    const link = node.value && links.value.get(node.value)
    if (!link) return
    const doc = documents.findDocument(link.target)
    const target = linkTarget(doc,link)
    if (!doc || !target) return { reason:'关联已失效，请在画布中重新选择目标。' }
    if (!isFlowchartSource(target.block.code)) return { reason:'关联的是其他图表，可返回画布打开。' }
    if (parents.includes(JSON.stringify([doc.id,target.index]))) return { reason:'此流程正在上级演练中，可返回上级继续。' }
    return { doc,target }
  })
  const child = shallowRef<RunPage>()
  const finished = ref(false)
  const failure = ref('')
  const loading = ref(false)
  let controller: AbortController | undefined
  function stop() {
    controller?.abort()
    controller = undefined
    loading.value = false
  }
  watch(steps, (_,__,cleanup) => {
    finished.value = false
    failure.value = ''
    cleanup(stop)
  },{immediate:true})
  async function enter() {
    const next = linked.value
    if (!next?.doc || !next.target || loading.value || child.value) return
    const { target, doc } = next
    const { theme, layout, nodeSizing } = doc.settings
    const request = new AbortController()
    controller = request
    loading.value = true
    failure.value = ''
    try {
      const source = target.block.code
      const image = await renderMermaidDiagram(source,theme,layout,nodeSizing,{ signal:request.signal })
      const latest = linked.value
      if (request.signal.aborted || !latest?.target || latest.doc.id !== doc.id || latest.target.index !== target.index ||
        latest.target.block.code !== source) return
      child.value = { source, image, title:latest.target.title, diagram:target.index, owner:doc.id, parents }
    } catch {
      if (!request.signal.aborted) failure.value = '子流程暂时无法渲染，可先继续当前演练。'
    } finally {
      if (controller === request) stop()
    }
  }
  function leave(done: boolean) {
    child.value = undefined
    finished.value = done
  }
  return { owner, linked, child, finished, failure, loading, enter, leave }
}
