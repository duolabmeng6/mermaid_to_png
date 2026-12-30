import mermaid, { type MermaidConfig } from 'mermaid'
import { nodeId, type AstNode } from '@mermaid-js/core/parser-kit'
import { diagramHeader } from './mermaidSourceLines'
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

// Mermaid assigns each attribute a distinct SVG data-ast, even within one line.
// Retain just the offsets. Relationship references must not shadow table declarations.
export function erRanges(ast: AstNode) {
  const ranges = new Map<string, AstNode['range']>()
  function index(node: AstNode) {
    if (node.type === 'Entity' && 'name' in node) ranges.set(nodeId(String(node.name)), node.range)
    else if (node.type === 'Attribute' || node.type === 'Relationship') ranges.set(node.id, node.range)
    if (node.type !== 'Relationship') node.children?.forEach(index)
  }
  index(ast)
  return ranges
}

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
    if (/^erDiagram\b/i.test(diagramHeader(source)?.text ?? '')) {
      const options = { id, config }
      const { parse } = await mermaid.prepare(source, options)
      return { svg: mermaid.renderSync(source, options).svg, ranges: erRanges(parse.ast) }
    }
    return { svg: (await mermaid.render(id, source, { config })).svg }
  } finally { activeMindmap = undefined }
}
