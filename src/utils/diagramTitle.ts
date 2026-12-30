import { flowchartStructure, isFlowchartSource } from './editFlowchartNode'
import { flowDocumentTitle } from './workDocuments'
import { getMindmapNodeLabel, isMindmapSource } from './editMindmapNode'
import { extractMermaidBlocks } from './extractMermaidBlocks'

/** A Markdown heading or a second diagram gives the document its own identity. */
export function mindmapTitle(source: string) {
  if (!source.includes('mindmap')) return
  const blocks = extractMermaidBlocks(source)
  if (blocks.length !== 1 || blocks[0].title || !isMindmapSource(blocks[0].code)) return
  return getMindmapNodeLabel(blocks[0].code, 0)?.replace(/[\r\n]+/g, ' ').trim() || undefined
}

function heading(source: string) {
  return mindmapTitle(source) ?? source.slice(0, 2048).match(/^\s*title:[ \t]*([^\n]+)/m)?.[1]?.trim()
}

/** Only use the diagram itself. Prompts and the rest of the conversation stay private. */
export function assistantDocumentTitle(source: string, fallback = 'AI 图表') {
  const title = heading(source)
  if (title) return title
  if (isFlowchartSource(source)) {
    for (const [id, label] of flowchartStructure(source).labels) {
      const step = label.replace(/<br\s*\/?>|[\r\n]+/gi, ' ').trim()
      if (step && step !== id && !/^(?:开始|起点|结束|终点|start|end)$/i.test(step)) return flowDocumentTitle(step)
    }
  }
  return fallback
}

export function suggestedDiagramTitle(source: string) {
  return heading(source) || source.slice(0, 2048).match(/^\s*[\w-]+\["?([^"\]\n]+)"?\]/m)?.[1]?.trim()
}
