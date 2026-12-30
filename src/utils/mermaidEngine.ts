import mermaid, { type MermaidConfig } from 'mermaid'
import { layered, type LayoutGraph, type LayoutModel } from '@mermaid-js/core/layout'
import { tree } from '@mermaid-js/core/layout/tree'
import { studioLayered } from './layeredLayout'
export { radialLayout } from './radialLayout'

// One site snapshot lets Mermaid 13 reuse prepared text across equivalent
// render options. Each job still supplies its own theme, limits and layout.
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
const flowchart = studioLayered(layered)
const loader = async () => flowchart
type Tree = (graph: LayoutGraph) => LayoutModel
type Radial = (graph: LayoutGraph, tree: Tree) => LayoutModel
let activeMindmap: Radial | undefined
mermaid.registerLayoutLoaders([
  { name: 'studio-layered', loader },
  { name: 'dagre', loader },
  { name: 'studio-radial', loader: async () => (graph, context) => activeMindmap
    ? activeMindmap(graph, input => tree(input, context))
    : tree(graph, context) },
])

let handDrawnReady: Promise<unknown> | undefined

// The shared render queue serializes Mermaid's global state across diagrams.
export async function drawSvg(id: string, source: string, config: MermaidConfig, radial?: Radial) {
  if (config.look === 'handDrawn') {
    handDrawnReady ??= import('@mermaid-js/plugin-hand-drawn').then(({ handDrawn }) => mermaid.registerPlugins([handDrawn]))
      .catch(error => { handDrawnReady = undefined; throw error })
    await handDrawnReady
  }
  // Reading .ready can force a full editor layout. Mermaid 13 also loads
  // any web fonts declared by the diagram during its own preparation.
  if (globalThis.document?.fonts?.status === 'loading') await document.fonts.ready
  activeMindmap = radial
  try {
    return (await mermaid.render(id, source, { config })).svg
  } finally { activeMindmap = undefined }
}
