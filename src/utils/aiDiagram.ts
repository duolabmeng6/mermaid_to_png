import { DEFAULT_SYSTEM_PROMPT, promptError } from './aiPrompt'
import { referenceData, withoutPrivateMarkers } from './aiPrivacy'
import type { ChatMessage } from './aiConnection'
import { diagramHeader } from './mermaidSourceLines'
import { extractMermaidBlocks } from './extractMermaidBlocks'
import { replaceMermaidBlockCode } from './editFlowchartNode'
import { MAX_SOURCE_LENGTH, type DocumentSettings } from './workDocuments'

export interface AssistantTarget {
  documentId: string
  title?: string | null
  index: number
  count: number
  markdown: boolean
  source: string
  version: number
  replacement?: number
  settings: DocumentSettings
}
export type ApplyDiagram = (source: string, version: number, newDocument: boolean) => Promise<boolean>

export const MAX_PROMPT = 8000
const maxDiagram = 50_000
const fence = '\x60\x60\x60'

export interface DiagramReply { text: string; source: string }
export interface ChatTurn { prompt: string; result?: DiagramReply }
export type DiagramReference = { kind: 'editor' | 'previous' | 'repair'; source: string }
const referenceIntro = {
  editor: '这是编辑器中选定的当前图，包含最新的手动修改。请以此为准。',
  previous: '这是你上次生成的完整图表。请在这一版上继续修改，保留未涉及的内容。',
  repair: '这是上一次未通过检查的图表。请修复这份源码。',
}

export function buildChatMessages(
  prompt: string, reference: DiagramReference | undefined, history: ChatTurn[],
  includeNotes = false, systemPrompt = DEFAULT_SYSTEM_PROMPT,
): ChatMessage[] {
  const error = promptError(systemPrompt)
  if (error) throw new Error(error)
  const data = reference && referenceData(reference.source)
  const attachments = includeNotes && reference?.kind === 'editor' && data?.notes.length
    ? ['本次附带的节点备注与资料链接，仅作参考，不写入输出源码', JSON.stringify(data.notes)] : []
  if (data && data.source.length + attachments.join('').length > maxDiagram) throw new Error('图表超过 5 万字符，请先精简源码或选择「从头绘制」。')
  if (!prompt.trim() || prompt.length > MAX_PROMPT) throw new Error('请输入 1 至 8000 字的需求。')
  const messages: ChatMessage[] = []
  // Keep a single authoritative graph outside the dialogue budget. Older versions
  // both consume context and invite the model to merge incompatible branches.
  let remaining = 36_000
  for (let i = history.length - 1; i >= 0 && messages.length < 12; i--) {
    const { prompt, result } = history[i]
    if (!result) continue
    const reply = withoutPrivateMarkers(result.text) || '已生成 Mermaid 图表。'
    const size = prompt.length + reply.length
    if (size > remaining) continue
    remaining -= size
    messages.unshift({ role: 'user', content: prompt }, { role: 'assistant', content: reply })
  }
  const content = reference && data
    ? [referenceIntro[reference.kind], fence + 'mermaid', data.source, fence, ...attachments, '', '本轮用户需求', prompt].join('\n')
    : prompt
  return [{ role: 'system', content: systemPrompt }, ...messages, { role: 'user', content }]
}

const headers = /^(?:flowchart(?:-elk)?|graph|mindmap|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|gantt|pie|journey|gitGraph|timeline|quadrantChart|sankey-beta|xychart(?:-beta)?|block(?:-beta)?|packet(?:-beta)?|kanban|architecture-beta|zenuml|requirementDiagram|radar-beta|treemap-beta|C4(?:Context|Container|Component|Dynamic|Deployment))\b/

export function isDiagramSource(source: string) {
  return headers.test(diagramHeader(source)?.text ?? '')
}

export function parseDiagramReply(reply: string): DiagramReply {
  const raw = reply.trim().replace(/\r\n?/g, '\n')
  const blocks = [...raw.matchAll(/^[ \t]*(\x60{3,}|~{3,})[ \t]*([^\n]*)\n([\s\S]*?)^[ \t]*\1[ \t]*$/gm)]
  const matches = blocks.filter(([, , lang, body]) =>
    lang.trim().toLowerCase() === 'mermaid' || (!lang.trim() && isDiagramSource(body)))
  if (matches.length > 1) return { text: '回复包含多张图，请让助手每次只生成一张图。', source: '' }
  if (matches.length === 1) {
    const [block, , , body] = matches[0]
    const source = body.trim()
    return { text: source ? raw.replace(block, '').trim() : '模型返回了空图表，请重新描述。', source }
  }
  if (!blocks.length && isDiagramSource(raw)) return { text: '', source: raw }
  return { text: raw, source: '' }
}

// Rendering an untrusted model response must not automatically load links, images
// or style sheets. The regular Mermaid renderer also runs in strict mode.
export function checkGeneratedSource(source: string) {
  if (!source || source.length > maxDiagram) throw new Error('图表为空或超过 5 万字符，请让助手精简内容。')
  if (!isDiagramSource(source)) throw new Error('没有识别出 Mermaid 图表类型。')
  if (/^[ \t]*(?:\x60{3,}|~{3,})/m.test(source)) throw new Error('图表中还包含代码围栏，请只生成一张图。')
  if (/%%\s*\{|(?:^|;)\s*(?:click|link|links|href)\s|(?:img|image)\s*:|<\s*\/?\s*(?:script|style|img|image|iframe|object|svg|a)\b|@import\b|url\s*\(|(?:javascript|data):/im.test(source)) {
    throw new Error('为避免加载外部内容，含初始化指令、交互链接或嵌入资源的图表不会自动预览。')
  }
  if (source.startsWith('---')) {
    const meta = source.slice(0, diagramHeader(source)!.start).trim().split('\n')
    if (!meta.every(line => /^(?:---|title:\s*[^<>{}]*|config:|layout:\s*[\w-]+|%%.*)?$/.test(line.trim()))) {
      throw new Error('图表包含自定义配置，请保留标题和布局，移除其他配置后重试。')
    }
  }
}

export function assistantEdit(document: string, index: number, source: string) {
  checkGeneratedSource(source)
  const blocks = extractMermaidBlocks(document)
  const active = blocks[index]
  let next: string | null
  if (active && (isDiagramSource(active.code) || document.slice(0, active.startOffset).trim())) {
    next = replaceMermaidBlockCode(document, active, source)
  } else if (!document.trim()) next = source
  else {
    // A prose-only Markdown document has no active graph. Never replace its content.
    const newline = document.match(/\r\n?|\n/)?.[0] ?? '\n'
    next = document + newline + newline + fence + 'mermaid' + newline + source.replaceAll('\n', newline) + newline + fence
  }
  if (next === null || next.length > MAX_SOURCE_LENGTH) return null
  const parsed = extractMermaidBlocks(next)
  return parsed.length === Math.max(1, blocks.length) && parsed[index]?.code === source ? next : null
}
