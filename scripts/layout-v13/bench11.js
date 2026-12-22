import mermaid from 'mermaid'
window.layoutBench = async (engine, source) => {
  const start = performance.now()
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default', fontFamily: 'Noto Sans CJK SC, Arial, sans-serif', htmlLabels: false })
  const result = await mermaid.render('bench', source)
  return { ms: performance.now() - start, svg: result.svg, warnings: [] }
}
