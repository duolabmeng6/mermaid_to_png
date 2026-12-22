// Run only inside a disposable archive, never inside the user's checkout.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
if (existsSync('.git') || !existsSync('node_modules/@mermaid-js/layout-elk')) throw Error('Use the isolated lab directory')
const file = 'src/composables/useMermaidRenderer.ts'
const source = readFileSync(file, 'utf8')
if (source.includes('layoutTrial')) throw Error('Start from a clean archive')
writeFileSync(file, source.replace('mermaid.initialize({', "mermaid.initialize({\n    ...(trialElk ? { layout: 'elk' } : {}),") + `
let trialElk = false
let count = 0
let registered = false
window.layoutTrial = async (engine, source) => {
  trialElk = engine === 'elk'
  if (trialElk && !registered) {
    const { default: loaders } = await import('@mermaid-js/layout-elk')
    const elk = loaders.find(item => item.name === 'elk')
    mermaid.registerLayoutLoaders([{...elk, loader: async () => {
      const renderer = await elk.loader()
      return { ...renderer, render: (...args) => { count++; return renderer.render(...args) } }
    }}])
    registered = true
  }
  const before = count
  const {svg} = await renderDiagram(source, 'indigo', readDiagramAppearance(null))
  if (count - before !== Number(trialElk)) throw Error('Unexpected engine')
  return svg
}
`)
writeFileSync('lab.html','<meta charset="utf-8"><body><script type="module" src="/src/composables/useMermaidRenderer.ts"></script></body>')
writeFileSync('src/composables/baseline.ts', source + `
window.layoutTrial = async (_, source) => (await renderDiagram(source, 'indigo', readDiagramAppearance(null))).svg
`)
writeFileSync('base.html','<meta charset="utf-8"><body><script type="module" src="/src/composables/baseline.ts"></script></body>')
