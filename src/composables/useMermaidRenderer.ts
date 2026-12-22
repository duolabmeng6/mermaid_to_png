import { jsonDiagram } from '../utils/jsonDiagram'
import { onMounted, ref, shallowRef, watch, type Ref } from 'vue'
import mermaid from 'mermaid'
import { RenderCache } from '../utils/renderCache'
import { isSmallEdit } from '../utils/editorInteraction'
import { RenderQueue } from '../utils/renderQueue'
import { getThemePreset, isDarkMermaidTheme } from '../data/themePresets'
import type { DiagramDimensions, MermaidTheme } from '../types/diagram'
import { applyDiagramLayout, type DiagramLayout } from '../utils/applyDiagramLayout'
import { isFlowchartSource } from '../utils/editFlowchartNode'
import { sourceLook, getAppearanceConfig, readDiagramAppearance, type NodeSizing } from '../utils/diagramAppearance'
export type { NodeSizing } from '../utils/diagramAppearance'
import { getSvgDimensions } from '../utils/exportDiagram'
import { radialLayout, type Position } from '../utils/radialLayout'
import { isMindmapSource } from '../utils/editMindmapNode'

const FONT_FAMILY =
  '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Source Han Sans SC", Arial, sans-serif'

const RENDER_DELAY = 100
let renderSequence = 0
const renderQueue = new RenderQueue()

interface Diagram { svg: string; dimensions: DiagramDimensions; positions?: Position[] }
export type RenderedMermaidDiagram = Diagram & { exportSvg: string }
type Template = Diagram & { id: string }
const templates = new RenderCache<Template>(12 * 1024 * 1024)
const priorities = { preview: 30, export: 20, thumbnail: 10 }

export function renderKey(source: string, theme: MermaidTheme, layout: DiagramLayout, sizing: NodeSizing) {
  return `${theme}\0${layout}\0${JSON.stringify(sizing)}\0${source}`
}

function nextId() {
  return `mermaid-diagram-${Date.now()}-${++renderSequence}`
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
  // Gantt diagrams can include a moving today marker and depend on the viewport.
  const reusable = !/^\s*gantt\b/m.test(source) && document.fonts?.status !== 'loading'
  const cached = () => reusable ? templates.get(key) : undefined
  const priority = options.priority ?? 'preview'
  let fresh = false
  const template = cached() ?? await renderQueue.enqueue(async () => {
    // A higher-priority request may have completed while this one was queued.
    const ready = cached()
    if (ready) return ready
    const mindmap = isMindmapSource(source)
    const diagram = await renderDiagram(applyDiagramLayout(source, layout), selectedTheme, sizing,
      mindmap && (layout === 'radial' || layout === 'tree')
        ? { layoutAlgorithm: layout === 'tree' ? 'dagre' : 'cose-bilkent' }
        : undefined, mindmap && layout !== 'tree' ? radialLayout(options.positions) : undefined)
    fresh = true
    if (reusable && !source.includes(diagram.id)) templates.set(key, diagram, diagram.svg.length * 2 + (diagram.positions?.length ?? 0) * 120)
    return diagram
  }, priorities[priority], options.signal)

  options.signal?.throwIfAborted()
  // Each mounted SVG needs its own namespace, including CSS and url(#marker).
  // Blob thumbnails and exports are isolated. Keep the original bytes for
  // PNG reuse across visits to a diagram, even when its live ID changes.
  const svg = fresh || priority !== 'preview' ? template.svg : template.svg.replaceAll(template.id, nextId())
  return { svg, exportSvg: template.svg, positions: template.positions, dimensions: { ...template.dimensions } }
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

  // The document bar restores the saved document before this hook runs.
  onMounted(() => {
    watch([code, theme, layout, nodeSizing, target, attempt], ([source, selectedTheme, selectedLayout, sizing, owner], previous, cleanup) => {
      // A last good render is only a typing aid for the same document and block.
      const switched = owner !== previous[4]
      if (switched || !source.trim()) {
        lastGood.value = ''
        preview.value = null
        errorMessage.value = ''
      }
      if (!source.trim()) {
        isRendering.value = false
        return
      }
      const controller = new AbortController()
      const { signal } = controller
      isRendering.value = true
      const run = async () => {
        try {
          const positions = !switched && previous[1] === selectedTheme && previous[2] === selectedLayout && previous[3] === sizing
            ? preview.value?.positions : undefined
          const result = await renderMermaidDiagram(source, selectedTheme, selectedLayout, sizing, { signal, positions })
          if (signal.aborted) return
          if (source === savedCode.value) lastGood.value = source
          preview.value = result
          errorMessage.value = ''
        } catch (error) {
          if (!signal.aborted) errorMessage.value = formatMermaidError(error)
        } finally {
          if (!signal.aborted) isRendering.value = false
        }
      }
      // Debounce small edits only. Pasting, undoing cached work and switching
      // settings should not wait for a typing pause.
      const delay = !switched && isSmallEdit(previous[0], source) && !templates.get(renderKey(source, selectedTheme, selectedLayout, sizing))
      const timer = delay ? window.setTimeout(run, RENDER_DELAY) : undefined
      cleanup(() => {
        controller.abort()
        window.clearTimeout(timer)
      })
      if (!delay) void run()
    }, { immediate: true })
  })

  return { preview, errorMessage, isRendering, lastGood, retry: () => attempt.value++ }
}

async function renderDiagram(
  source: string,
  selectedTheme: MermaidTheme,
  nodeSizing: NodeSizing,
  mindmapLayout?: { layoutAlgorithm: string },
  radial?: ReturnType<typeof radialLayout>,
): Promise<Template> {
  const selectedPreset = getThemePreset(selectedTheme)
  const id = nextId()
  const indigo = selectedPreset.group === 'indigo'
  const fontFamily = indigo ? 'Arimo, Arial, "Liberation Sans", Helvetica, ' + FONT_FAMILY : FONT_FAMILY
  const json = jsonDiagram(source, id, isDarkMermaidTheme(selectedTheme), indigo ? selectedPreset.palette : undefined)
  if (json) return { id, svg: json, dimensions: getSvgDimensions(json) }
  const appearance = getAppearanceConfig(nodeSizing)
  const flow = isFlowchartSource(source)
  const explicit = flow ? sourceLook(source) : undefined
  const hand = flow && (explicit ?? nodeSizing.look) === 'handDrawn'
  mermaid.initialize({
    ...(hand ? { look: 'handDrawn', handDrawnSeed: 42 } : {}),
    ...appearance,
    ...(mindmapLayout ? { layout: mindmapLayout.layoutAlgorithm } : {}),
    // HTML labels produce foreignObject elements that block PNG export in Chromium.
    secure: [
      ...(mermaid.mermaidAPI.defaultConfig.secure ?? []),
      'htmlLabels',
      ...(mindmapLayout ? ['layout'] : []),
    ],
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: selectedPreset.mermaidTheme,
    fontFamily,
    htmlLabels: false,
    // Mermaid 11.17 positions SVG labels at x=0 for centered shapes, but
    // mindmap styles omit the anchor used by those shapes. Keep this inside
    // the generated SVG so preview, thumbnails and exports agree.
    themeCSS: '.mindmap-node > .label[transform^="translate(0,"] text { text-anchor: middle; }' +
      (indigo ? '.node rect.label-container:is([rx="0"], :not([rx])) { rx: 6px; ry: 6px; }' : ''),
    themeVariables: {
      ...selectedPreset.themeVariables,
      fontFamily,
      ...appearance.themeVariables,
    },
    flowchart: {
      useMaxWidth: true,
      ...appearance.flowchart,
    },
    mindmap: { ...appearance.mindmap, ...mindmapLayout, ...(radial && { placeBranches: radial.placeBranches }) },
    sequence: {
      useMaxWidth: true,
    },
  })

  if ('fonts' in document) await document.fonts.ready
  const { svg } = await mermaid.render(id, source)
  return {
    id,
    svg,
    positions: radial?.positions,
    dimensions: getSvgDimensions(svg),
  }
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
