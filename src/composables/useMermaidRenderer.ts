import { jsonDiagram } from '../utils/jsonDiagram'
import { onMounted, ref, shallowRef, watch, type Ref } from 'vue'
import { RenderCache } from '../utils/renderCache'
import { isSmallEdit } from '../utils/editorInteraction'
import { RenderQueue } from '../utils/renderQueue'
import { getThemePreset, isDarkMermaidTheme } from '../data/themePresets'
import type { DiagramDimensions, MermaidTheme } from '../types/diagram'
import { applyDiagramLayout, type DiagramLayout } from '../utils/applyDiagramLayout'
import { isFlowchartSource } from '../utils/editFlowchartNode'
import { sourceEngine, sourceLook, getAppearanceConfig, readDiagramAppearance, type NodeSizing } from '../utils/diagramAppearance'
export type { NodeSizing } from '../utils/diagramAppearance'
import { getSvgDimensions } from '../utils/exportDiagram'
import { radialLayout, type Position } from '../utils/radialLayout'
import { studioLayered } from '../utils/layeredLayout'
import { radialLayout13 } from '../utils/radialLayout13'
import { isMindmapSource } from '../utils/editMindmapNode'

const FONT_FAMILY =
  '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Source Han Sans SC", Arial, sans-serif'

let mermaidReady: Promise<typeof import('mermaid').default> | undefined
let activeMindmap: { source: string; radial: ReturnType<typeof radialLayout> } | undefined
async function getMermaid() {
  mermaidReady ??= Promise.all([import('mermaid'), import('@mermaid-js/core/layout'), import('@mermaid-js/core/layout/tree')])
    .then(([module, core, mindmap]) => {
      const mermaid = module.default
      const layered = studioLayered(core.layered)
      const loader = async () => layered
      // The old 'dagre' name in mindmap sources resolves to the very same layout.
      mermaid.registerLayoutLoaders([{name: 'studio-layered', loader}, {name: 'dagre', loader}])
      mermaid.registerLayoutLoaders([{name: 'studio-radial', loader: async () => (graph, context) => {
        const base = mindmap.tree(graph, context)
        return activeMindmap ? radialLayout13(graph, base, activeMindmap.source, activeMindmap.radial, activeMindmap.radial.previous) : base
      }}])
      return mermaid
    }).catch(error => { mermaidReady = undefined; throw error })
  return mermaidReady
}

const RENDER_DELAY = 100
let renderSequence = 0
let handDrawnReady: Promise<unknown> | undefined
const renderQueue = new RenderQueue()

interface Diagram { svg: string; dimensions: DiagramDimensions; positions?: Position[] }
export type RenderedMermaidDiagram = Diagram & { exportSvg: string }
type Template = Diagram & { id: string }
const templates = new RenderCache<Template>(12 * 1024 * 1024)
const priorities = { preview: 30, export: 20, thumbnail: 10 }

export function renderKey(source: string, theme: MermaidTheme, layout: DiagramLayout, sizing: NodeSizing) {
  // An old editor's engine preference is metadata only. Share its render cache.
  const { engine: _legacy, ...appearance } = sizing
  return `${theme}\0${layout}\0${JSON.stringify(appearance)}\0${source}`
}

function nextId() {
  return `mermaid-diagram-${Date.now()}-${++renderSequence}`
}

// The Gantt today marker and font metrics can change without a source edit.
const canReuse = (source: string) => !/^\s*gantt\b/m.test(source) && document.fonts?.status !== 'loading'
function materialize(template: Template, mounted: boolean): RenderedMermaidDiagram {
  // Each mounted SVG needs its own namespace, including CSS and url(#marker).
  // Blob thumbnails and exports are isolated. Keep the original bytes for
  // PNG reuse across visits to a diagram, even when its live ID changes.
  const svg = mounted ? template.svg.replaceAll(template.id, nextId()) : template.svg
  return { svg, exportSvg: template.svg, positions: template.positions, dimensions: { ...template.dimensions } }
}

export async function renderMermaidDiagram(
  source: string,
  selectedTheme: MermaidTheme,
  layout: DiagramLayout = 'source',
  nodeSizing: NodeSizing = readDiagramAppearance(null),
  options: { priority?: keyof typeof priorities; signal?: AbortSignal; positions?: Position[] } = {},
): Promise<RenderedMermaidDiagram> {
  const sizing = readDiagramAppearance(nodeSizing)
  const key = renderKey(source, selectedTheme, layout, sizing)
  const reusable = canReuse(source)
  const cached = () => reusable ? templates.get(key) : undefined
  const priority = options.priority ?? 'preview'
  let fresh = false
  const template = cached() ?? await renderQueue.enqueue(async () => {
    // A higher-priority request may have completed while this one was queued.
    const ready = cached()
    if (ready) return ready
    const mindmap = isMindmapSource(source)
    const explicit = mindmap ? sourceEngine(source) : undefined
    const radial = mindmap && (layout === 'radial' || (layout === 'source' && (!explicit || explicit === 'cose-bilkent')))
    const diagram = await renderDiagram(applyDiagramLayout(source, layout), selectedTheme, sizing,
      radial ? 'studio-radial' : mindmap && layout === 'tree' ? 'studio-layered' : undefined,
      radial ? radialLayout(options.positions) : undefined)
    fresh = true
    if (reusable && !source.includes(diagram.id)) templates.set(key, diagram, diagram.svg.length * 2 + (diagram.positions?.length ?? 0) * 120)
    return diagram
  }, priorities[priority], options.signal)

  options.signal?.throwIfAborted()
  return materialize(template, !fresh && priority === 'preview')
}

export function useMermaidRenderer(
  code: Ref<string>,
  theme: Ref<MermaidTheme>,
  layout: Ref<DiagramLayout>,
  nodeSizing: Ref<NodeSizing>,
  target: Readonly<Ref<string>>,
  savedCode: Readonly<Ref<string>> = code,
) {
  const preview = shallowRef<RenderedMermaidDiagram | null>(null)
  const lastGood = ref('')
  const attempt = ref(0)
  const errorMessage = ref('')
  const isRendering = ref(false)

  // Only incremental edits in the source textarea need a typing delay.
  // A committed node/edge label or an undo is already a complete edit.
  let input: string | undefined
  function markInput() { input = code.value }

  // The document bar restores the saved document before this hook runs.
  onMounted(() => {
    watch([code, theme, layout, nodeSizing, target, attempt], ([source, selectedTheme, selectedLayout, sizing, owner], previous, cleanup) => {
      const typed = input === source
      input = undefined
      const switched = owner !== previous[4]
      const empty = !source.trim()
      if (switched || empty) {
        lastGood.value = errorMessage.value = ''
        preview.value = null
      }
      const publish = (result: RenderedMermaidDiagram) => {
        if (source === savedCode.value) lastGood.value = source
        preview.value = result
        errorMessage.value = ''
        isRendering.value = false
      }
      // Publish cache hits during this update. A separate loading frame would
      // tear down the previous SVG and its controls before replacing them.
      if (empty) { isRendering.value = false; return }
      const key = renderKey(source, selectedTheme, selectedLayout, readDiagramAppearance(sizing))
      const hit = canReuse(source) && templates.get(key)
      if (hit) return publish(materialize(hit, true))

      const controller = new AbortController()
      const { signal } = controller
      isRendering.value = true
      const positions = !switched && previous[1] === selectedTheme && previous[2] === selectedLayout && previous[3] === sizing
        ? preview.value?.positions : undefined
      const run = () => renderMermaidDiagram(source, selectedTheme, selectedLayout, sizing, { signal, positions }).then(
        result => { if (!signal.aborted) publish(result) },
        error => {
          if (signal.aborted) return
          errorMessage.value = formatMermaidError(error)
          isRendering.value = false
        },
      )
      const delay = typed && !switched && isSmallEdit(previous[0], source)
      const timer = delay ? window.setTimeout(run, RENDER_DELAY) : undefined
      cleanup(() => { controller.abort(); window.clearTimeout(timer) })
      if (!delay) void run()
    }, { immediate: true })
  })

  return { preview, errorMessage, isRendering, lastGood, markInput, retry: () => attempt.value++ }
}

async function renderDiagram(
  source: string,
  selectedTheme: MermaidTheme,
  nodeSizing: NodeSizing,
  mindmapLayout?: string,
  radial?: ReturnType<typeof radialLayout>,
): Promise<Template> {
  const selectedPreset = getThemePreset(selectedTheme)
  const id = nextId()
  const indigo = selectedPreset.group === 'indigo'
  const fontFamily = indigo ? 'Arimo, Arial, "Liberation Sans", Helvetica, ' + FONT_FAMILY : FONT_FAMILY
  const json = jsonDiagram(source, id, isDarkMermaidTheme(selectedTheme), indigo ? selectedPreset.palette : undefined)
  if (json) return { id, svg: json, dimensions: getSvgDimensions(json) }
  const mermaid = await getMermaid()
  const appearance = getAppearanceConfig(nodeSizing)
  const flow = isFlowchartSource(source)
  // These document formats have their own routing and lane decorations.
  // Leave their source directives to Mermaid, including validation.
  const specialized = flow && ['swimlane', 'compass'].includes(sourceEngine(source) ?? '')
  const layout = flow && !specialized ? 'studio-layered' : mindmapLayout
  const explicit = flow ? sourceLook(source) : undefined
  const hand = flow && (explicit ?? nodeSizing.look) === 'handDrawn'
  if (hand) {
    handDrawnReady ??= import('@mermaid-js/plugin-hand-drawn').then(({ handDrawn }) => mermaid.registerPlugins([handDrawn]))
      .catch(error => { handDrawnReady = undefined; throw error })
    await handDrawnReady
  }
  mermaid.initialize({
    ...(hand ? { look: 'handDrawn', handDrawnSeed: 42 } : {}),
    ...appearance,
    ...(layout ? { layout } : {}),
    // HTML labels produce foreignObject elements that block PNG export in Chromium.
    secure: ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'suppressErrorRendering',
      'maxEdges', 'htmlLabels', ...(layout ? ['layout'] : [])],
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: selectedPreset.mermaidTheme,
    fontFamily,
    themeVariables: { ...selectedPreset.themeVariables, fontFamily, ...appearance.themeVariables },
    flowchart: { useMaxWidth: true, ...appearance.flowchart },
    sequence: { useMaxWidth: true },
  })

  // Reading .ready can force a full editor layout. Mermaid 13 also loads
  // any web fonts declared by the diagram during its own preparation.
  if (document.fonts?.status === 'loading') await document.fonts.ready
  activeMindmap = radial ? { source, radial } : undefined
  try {
    const { svg } = await mermaid.render(id, source)
    return { id, svg, positions: radial?.positions, dimensions: getSvgDimensions(svg) }
  } finally { activeMindmap = undefined }
}

function formatMermaidError(error: unknown): string {
  const rawMessage = error instanceof Error ? error.message : String(error)
  const cleaned = rawMessage
    .replace(/^Error:\s*/i, '')
    .replace(/\nmermaid version [\s\S]*$/i, '')
    .trim()

  if (!cleaned) return 'Mermaid 代码解析失败，请检查语法。'

  const lines = cleaned.split('\n').filter(Boolean)
  return lines.slice(0, 8).join('\n')
}
