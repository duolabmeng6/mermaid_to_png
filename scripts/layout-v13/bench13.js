import mermaid from 'mermaid'
import elkLoaders from '@mermaid-js/layout-elk'
import { layered } from '@mermaid-js/core/layout'
let count = 0
let ordered = 0
const elk = elkLoaders.find(item => item.name === 'elk')
mermaid.registerLayoutLoaders([{ ...elk, loader: async () => {
  const layout = await elk.loader()
  return (graph, context) => { count++; return layout(graph, context) }
} }, {
  name: 'studio-layered',
  loader: async () => (graph, context) => {
    ordered++
    return layered({ ...graph, __studioKeepSiblingOrder: true }, context)
  },
}])
window.layoutBench = async (engine, source) => {
  const before = count, beforeOrdered = ordered
  const start = performance.now()
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default', fontFamily: 'Noto Sans CJK SC, Arial, sans-serif', layout: engine === 'studio' ? 'studio-layered' : engine })
  const result = await mermaid.render('bench', source)
  const calls = count - before
  if (calls !== (engine === 'elk' ? 1 : 0)) throw new Error('Wrong layout selected: ' + calls)
  if (ordered - beforeOrdered !== (engine === 'studio' ? 1 : 0)) throw new Error('Wrong sibling ordering mode')
  return { ms: performance.now() - start, svg: result.svg, warnings: result.warnings ?? [] }
}
