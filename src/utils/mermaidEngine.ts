import mermaid, { type MermaidConfig } from 'mermaid'
import type { AstNode } from '@mermaid-js/core/parser-kit'
import type { SourceSpan } from './previewSource'
import { isFlowchartSource } from './editFlowchartNode'
import { isMindmapSource } from './editMindmapNode'
import { layered, type LayoutGraph, type LayoutModel } from '@mermaid-js/core/layout'
import { tree } from '@mermaid-js/core/layout/tree'
import { studioLayered } from './layeredLayout'
export { radialLayout } from './radialLayout'
export { previewTextEdit as editText } from './previewText'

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

// Reuse parser offsets. A repeated message has its own #2 id. A declaration
// after an earlier reference has an @2 id but labels the original SVG node.
function sourceRanges(ast: AstNode, symbols?: SourceSpan['symbols']) {
  const ranges = new Map<string, SourceSpan>()
  function index(node: AstNode, parent?: string) {
    const { type, id, range } = node
    const span = symbols ? { ...range, symbols } : range
    if (id && range.start < range.end) ranges.set(id, span)
    if (type === 'Class' || type === 'Participant' || (type === 'Entity' && parent !== 'Relationship') ||
        (type === 'State' && 'description' in node)) ranges.set(id.replace(/@\d+$/, ''), span)
    for (const child of node.children ?? []) index(child, type)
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
    if (!isFlowchartSource(source) && !isMindmapSource(source)) {
      const options = { id, config }
      const { parse, diagramType } = await mermaid.prepare(source, options)
      const symbols = diagramType === 'gitGraph' ? parse.symbols.filter(s => s.kind === 'commit')
        : diagramType === 'wardley' ? parse.symbols : undefined
      return { svg: mermaid.renderSync(source, options).svg, ranges: sourceRanges(parse.ast, symbols) }
    }
    return { svg: (await mermaid.render(id, source, { config })).svg }
  } finally { activeMindmap = undefined }
}
