import { fromBase64, toBase64 } from './base64'
import { isEditableFlowchartNodeId, scanMermaidSourceLines } from './mermaidSourceLines'
export interface NodeAnnotation { note: string; url: string }
export const MINDMAP_NOTE_PREFIX = '%% mermaid-image-studio:node-note:v1 '
const FLOW_PREFIX = '%% mermaid-image-studio:flow-note:v1 '
export function normalizeNodeAnnotation(value: NodeAnnotation): NodeAnnotation {
  if (!value || typeof value.note !== 'string' || typeof value.url !== 'string' || value.note.length > 4000 || value.url.length > 2048) {
    throw new Error('备注最多 4000 字，链接最多 2048 字。')
  }
  const note = value.note.trim()
  const url = value.url.trim()
  if (url) {
    let parsed: URL
    try { parsed = new URL(url) } catch { throw new Error('请输入完整的 http:// 或 https:// 链接。') }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
      throw new Error('仅支持不包含账号密码的 HTTP 或 HTTPS 链接。')
    }
  }
  return { note, url }
}
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
export function encodeCommentData(value: unknown): string {
  return toBase64(encoder.encode(JSON.stringify(value)))
}
export function decodeCommentData(value: string, maxBytes = 48_000): unknown {
  return JSON.parse(decoder.decode(fromBase64(value, maxBytes)))
}
export function decodeNodeAnnotation(value: string): NodeAnnotation | null {
  try { return normalizeNodeAnnotation(decodeCommentData(value) as NodeAnnotation) } catch { return null }
}
export function flowEntries(source: string) {
  if (!source.includes(FLOW_PREFIX)) return []
  return scanMermaidSourceLines(source).flatMap(line => {
    if (line.protected || !line.content.startsWith(FLOW_PREFIX)) return []
    try {
      const value = decodeCommentData(line.content.slice(FLOW_PREFIX.length)) as NodeAnnotation & { nodeId: string }
      if (typeof value.nodeId !== 'string' || !isEditableFlowchartNodeId(value.nodeId)) return []
      return [{ line, nodeId: value.nodeId, annotation: normalizeNodeAnnotation(value) }]
    } catch { return [] }
  })
}
export function flowAnnotations(source: string) {
  return new Map(flowEntries(source).map(({ nodeId, annotation }) => [nodeId, annotation]))
}
export function readFlowchartNodeAnnotation(source: string, nodeId: string): NodeAnnotation | null {
  return flowAnnotations(source).get(nodeId) ?? null
}
export function removeFlowchartNodeAnnotation(source: string, ids: string | Pick<ReadonlySet<string>, 'has'>) {
  let cursor = 0
  const parts = []
  for (const { line, nodeId } of flowEntries(source)) {
    if (typeof ids === 'string' ? ids !== nodeId : !ids.has(nodeId)) continue
    const offset = source.endsWith('\r\n', line.start) ? 2 : 1
    parts.push(source.slice(cursor, Math.max(0, line.start - offset)))
    cursor = line.end
  }
  return cursor ? parts.join('') + source.slice(cursor) : source
}
export function updateFlowchartNodeAnnotations(source: string, notes: ReadonlyMap<string, NodeAnnotation>) {
  const lines = [removeFlowchartNodeAnnotation(source, notes)]
  for (const [nodeId, value] of notes) {
    if (!isEditableFlowchartNodeId(nodeId)) throw new Error('节点编号无效。')
    const annotation = normalizeNodeAnnotation(value)
    if (annotation.note || annotation.url) lines.push(FLOW_PREFIX + encodeCommentData({ nodeId, ...annotation }))
  }
  return lines.join(source.match(/\r\n?|\n/)?.[0] ?? '\n')
}
export function updateFlowchartNodeAnnotation(source: string, nodeId: string, value: NodeAnnotation) {
  return updateFlowchartNodeAnnotations(source, new Map([[nodeId, value]]))
}
