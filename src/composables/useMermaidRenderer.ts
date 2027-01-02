import starter from '../assets/starter.json'
import { onBeforeMount, ref, shallowRef, watch, type Ref } from 'vue'
import { RenderCache } from '../utils/renderCache'
import { isSmallEdit, whenIdle } from '../utils/editorInteraction'
import { RenderQueue } from '../utils/renderQueue'
import { getThemePreset, isDarkMermaidTheme } from '../data/themePresets'
import type { DiagramDimensions, MermaidTheme } from '../types/diagram'
import { applyDiagramLayout, type DiagramLayout } from '../utils/applyDiagramLayout'
import { isFlowchartSource } from '../utils/editFlowchartNode'
import { sourceEngine, sourceLook, getAppearanceConfig, readDiagramAppearance, type NodeSizing } from '../utils/diagramAppearance'
export type { NodeSizing } from '../utils/diagramAppearance'
import { getSvgDimensions } from '../utils/exportDiagram'
import type { SourceSpan } from '../utils/previewSource'
import type { Position, RadialState } from '../utils/radialLayout'
import { isMindmapSource } from '../utils/editMindmapNode'

const FONT_FAMILY =
  '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Source Han Sans SC", Arial, sans-serif'

let renderSequence = 0
const renderQueue = new RenderQueue()
// Even a cached dynamic import can yield to a frame between an edit and its SVG.
let engine: typeof import('../utils/mermaidEngine') | undefined

interface Diagram {
  svg: string
  dimensions: DiagramDimensions
  positions?: Position[]
  ranges?: ReadonlyMap<string, SourceSpan>
  editText?: typeof import('../utils/previewText').previewTextEdit
}
export type RenderedMermaidDiagram = Diagram & { exportSvg: string }
type Template = Diagram & { id: string }
const templates = new RenderCache<Template>(12 * 1024 * 1024)
// Only the bundled example can reuse a pre-rendered SVG. A stored document
// with different text, theme, layout or font metrics still renders normally.
function starterPreview(key: string, source: string, selectedTheme: MermaidTheme, sizing: NodeSizing) {
  if (import.meta.env.MODE !== 'production' || key !== starter.key || typeof OffscreenCanvas === 'undefined') return
  try {
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')
    if (!ctx) return
    ctx.font = starter.font
    const metrics = ctx.measureText('Mg')
    if (metrics.fontBoundingBoxAscent !== starter.ascent || metrics.fontBoundingBoxDescent !== starter.descent ||
        Math.round(ctx.measureText('信息完整吗？').width) !== starter.width) return
  } catch { return }
  const { id, svg } = starter
  const result = { id, svg, dimensions: getSvgDimensions(svg) }
  templates.set(key, result, svg.length * 2)
  // Keep module evaluation and first layout in separate idle periods.
  // Only the bundled sample is prepared. A real render takes priority and
  // still owns the visible SVG, even if this optional work fails.
  whenIdle(() => {
    if (!engine) import('../utils/mermaidEngine').then(m => {
      whenIdle(() => {
        if (engine) return
        engine = m
        void renderQueue.enqueue(() => renderDiagram(source, selectedTheme, sizing)).catch(() => {})
      })
    }).catch(() => {})
  })
  return result
}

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
  const { editText, ranges, positions, dimensions } = template
  return { svg, exportSvg: template.svg, editText, ranges, positions, dimensions: { ...dimensions } }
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
    const explicit = mindmap && layout === 'source' ? sourceEngine(source) : undefined
    // Mermaid falls back to a radial tree for unregistered ELK names.
    const tree = (mindmap && layout === 'tree') || explicit === 'elk' || explicit === 'elk.layered'
    const radial = mindmap && (layout === 'radial' || (layout === 'source' && (!explicit || explicit === 'cose-bilkent')))
    const diagram = await renderDiagram(applyDiagramLayout(source, layout), selectedTheme, sizing,
      radial ? 'studio-radial' : tree ? 'studio-layered' : undefined,
      radial ? { previous: options.positions } : undefined)
    fresh = true
    if (reusable && !source.includes(diagram.id)) {
      const bytes = diagram.svg.length * 2 + (diagram.positions?.length ?? 0) * 120 + (diagram.ranges?.size ?? 0) * 128
      templates.set(key, diagram, bytes)
    }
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

  // The workspace restores the document before the first preview and DOM mount.
  onBeforeMount(() => {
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
      const hit = canReuse(source) && (templates.get(key) ?? (!previous.length && starterPreview(key, source, selectedTheme, sizing)))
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
      // A short source can expand into a dense graph. Bound both sides before
      // shortening the pause, and still coalesce a typical held key (~33 ms).
      const small = source.length <= 800 && (preview.value?.svg.length ?? Infinity) <= 20_000
      const timer = delay ? window.setTimeout(run, small ? 46 : 100) : undefined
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
  radial?: RadialState,
): Promise<Template> {
  const selectedPreset = getThemePreset(selectedTheme)
  const id = nextId()
  const indigo = selectedPreset.group === 'indigo'
  const fontFamily = indigo ? 'Arimo, Arial, "Liberation Sans", Helvetica, ' + FONT_FAMILY : FONT_FAMILY
  if (/^json\b/i.test(source)) {
    const { jsonDiagram, editText } = await import('../utils/jsonDiagram')
    const json = jsonDiagram(source, id, isDarkMermaidTheme(selectedTheme), indigo ? selectedPreset.palette : undefined)
    if (json) return { id, editText, svg: json, dimensions: getSvgDimensions(json) }
  }
  engine ??= await import('../utils/mermaidEngine')
  const { radialLayout, editText } = engine
  const appearance = getAppearanceConfig(nodeSizing)
  const flow = isFlowchartSource(source)
  // These document formats have their own routing and lane decorations.
  // Leave their source directives to Mermaid, including validation.
  const specialized = flow && ['swimlane', 'compass'].includes(sourceEngine(source) ?? '')
  const layout = flow && !specialized ? 'studio-layered' : mindmapLayout
  const explicit = flow ? sourceLook(source) : undefined
  const hand = flow && (explicit ?? nodeSizing.look) === 'handDrawn'
  const { svg, ranges } = await engine.drawSvg(id, source, {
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
  }, radial ? (graph, tree) => radialLayout(graph, source, radial, tree) : undefined)
  return { id, svg, editText, ranges, positions: radial?.positions, dimensions: getSvgDimensions(svg) }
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
