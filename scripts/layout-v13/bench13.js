import mermaid from 'mermaid'
import elkLoaders from '@mermaid-js/layout-elk'
let count = 0
const elk = elkLoaders.find(item => item.name === 'elk')
mermaid.registerLayoutLoaders([{ ...elk, loader: async () => {
  const layout = await elk.loader()
  return (graph, context) => { count++; return layout(graph, context) }
} }])
window.layoutBench = async (engine, source) => {
  const before = count
  const start = performance.now()
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default', fontFamily: 'Noto Sans CJK SC, Arial, sans-serif', layout: engine === 'elk' ? 'elk' : 'layered' })
  const result = await mermaid.render('bench', source)
  const calls = count - before
  if (calls !== (engine === 'elk' ? 1 : 0)) throw new Error('Wrong layout selected: ' + calls)
  return { ms: performance.now() - start, svg: result.svg, warnings: result.warnings ?? [] }
}
