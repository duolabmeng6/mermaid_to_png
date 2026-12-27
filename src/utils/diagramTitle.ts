import { getMindmapNodeLabel, isMindmapSource } from './editMindmapNode'
import { extractMermaidBlocks } from './extractMermaidBlocks'

/** A Markdown heading or a second diagram gives the document its own identity. */
export function mindmapTitle(source: string) {
  if (!source.includes('mindmap')) return
  const blocks = extractMermaidBlocks(source)
  if (blocks.length !== 1 || blocks[0].title || !isMindmapSource(blocks[0].code)) return
  return getMindmapNodeLabel(blocks[0].code, 0)?.replace(/[\r\n]+/g, ' ').trim() || undefined
}

export function suggestedDiagramTitle(source: string) {
  const start = source.slice(0, 2048)
  return mindmapTitle(source) ?? start.match(/^\s*title:\s*([^\n]+)/m)?.[1]?.trim()
    ?? start.match(/^\s*[\w-]+\["?([^"\]\n]+)"?\]/m)?.[1]?.trim()
}
