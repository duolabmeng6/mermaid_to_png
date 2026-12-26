import { flowchartStructure, isFlowchartSource } from './editFlowchartNode'
import { getMindmapNodeStructure, isMindmapSource, mindmapAnnotations } from './editMindmapNode'
import { createSvgBlob } from './exportDiagram'
import { flowElements } from './flowElements'
import { createRun } from './flowRun'
import { flowEntries, type NodeAnnotation } from './nodeAnnotation'

export interface Bounds { x: number; y: number; width: number; height: number }
export interface OfficeNode extends Bounds { label: string; annotation?: NodeAnnotation }
export interface OfficeEdge { from: number; to: number; label: string; arrow?: string }
export interface OfficeDiagram {
  svg: string
  width: number
  height: number
  nodes: OfficeNode[]
  edges: OfficeEdge[]
  starts: number[]
  kind: 'flow' | 'mind' | 'other'
}

// Translate SVG positions (including transforms and negative viewBox origins)
// to the same page coordinates used in HTML and presentation exports.
export function pageBounds(root: SVGSVGElement, el: SVGGraphicsElement) {
  const origin = root.getBoundingClientRect()
  const box = el.getBoundingClientRect()
  return { x: box.left - origin.left, y: box.top - origin.top, width: box.width, height: box.height }
}

function inspect(root: SVGSVGElement, source: string) {
  const nodes: OfficeNode[] = [], edges: OfficeEdge[] = [], starts: number[] = []
  let kind: OfficeDiagram['kind'] = 'other'
  function add(el: SVGGraphicsElement, label: string, annotation?: NodeAnnotation) {
    el.dataset.item = String(nodes.length)
    nodes.push({ label, ...pageBounds(root, el), annotation })
  }
  if (isFlowchartSource(source)) {
    const graph = flowchartStructure(source)
    const elements = flowElements(root, graph)
    if (elements.complete) {
      kind = 'flow'
      const indexes = new Map<string, number>()
      const notes = new Map(flowEntries(source).map(item => [item.nodeId, item.annotation]))
      for (const [id, label] of graph.labels) {
        indexes.set(id, nodes.length)
        add(elements.nodes.get(id) as SVGGElement, label || id, notes.get(id))
      }
      const run = createRun(graph)
      for (const [i, edge] of graph.edges.entries()) {
        for (const el of elements.links.get(i)!) el.dataset.route = String(i)
        edges.push({ from: indexes.get(edge.from)!, to: indexes.get(edge.to)!, label: edge.label, arrow: edge.arrow })
      }
      if (!run.error) starts.push(...run.starts.map(id => indexes.get(id)!))
    }
  } else if (isMindmapSource(source)) {
    const tree = getMindmapNodeStructure(source)
    const groups = root.querySelectorAll<SVGGElement>('g.mindmap-node[data-id]')
    const paths = new Map(Array.from(root.querySelectorAll<SVGElement>('.mindmap-edges [data-id]'), el => [el.dataset.id, el]))
    if (groups.length === tree.length) {
      kind = 'mind'
      const notes = new Map(mindmapAnnotations(source).map(item => [item.index, item.annotation]))
      for (const [i, node] of tree.entries()) {
        add(groups[i], node.label, notes.get(i))
        if (node.parentIndex === null) continue
        const connection = paths.get('edge:' + (groups[i].dataset.ast || groups[i].dataset.id))
        if (connection) {
          connection.dataset.item = String(i)
          connection.dataset.route = String(edges.length)
        }
        edges.push({ from: node.parentIndex, to: i, label: '' })
      }
    }
  }
  if (!nodes.length) {
    for (const el of root.querySelectorAll<SVGGraphicsElement>('text,foreignObject')) {
      const label = el.textContent?.trim()
      if (label && !el.closest('defs, marker') && el.getBoundingClientRect().width > 0) add(el, label)
    }
  }
  return { nodes, edges, starts, kind }
}

// Only accept this editor's rendered image. Never attach an uploaded SVG or
// model response. Keep measurement styles isolated from the surrounding editor.
export async function officeDiagram(source: string, svg: string, background: string): Promise<OfficeDiagram> {
  const text = await createSvgBlob(svg, background).text()
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = doc.documentElement as unknown as SVGSVGElement
  if (root.localName !== 'svg') throw new Error('无法读取当前图片，请重新预览。')
  for (const el of root.querySelectorAll('script,iframe,object,embed,metadata,link,animate,set,animateTransform')) el.remove()
  for (const el of [root, ...root.querySelectorAll('*')]) {
    for (const a of Array.from(el.attributes)) {
      if (/^on/i.test(a.localName) || a.localName === 'src' ||
          (a.localName === 'href' && !a.value.startsWith('#'))) el.removeAttributeNode(a)
    }
  }
  return measureDiagram(root, () => {
    const { width, height } = root.getBoundingClientRect()
    if (!width || !height) throw new Error('无法测量图表尺寸。')
    const details = inspect(root, source)
    for (const el of root.querySelectorAll('[data-ast]')) el.removeAttribute('data-ast')
    return { width, height, ...details, svg: new XMLSerializer().serializeToString(root) }
  })
}

export function measureDiagram<T>(root: SVGSVGElement, inspect: () => T): T {
  const container = document.createElement('div')
  container.style.cssText = 'position:fixed;inset:0;visibility:hidden;overflow:hidden;pointer-events:none;contain:strict'
  container.attachShadow({ mode: 'closed' }).append(root)
  document.body.append(container)
  try { return inspect() } finally { container.remove() }
}
