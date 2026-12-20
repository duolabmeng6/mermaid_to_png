import { extractMermaidBlocks, type MermaidBlock } from './extractMermaidBlocks'

export function diagnoseDiagram(message: string, block: MermaidBlock | null, index: number, count: number) {
  if (!message) return
  if (!block) return { line: 1, hint: '请检查 Mermaid 图表声明或 Markdown 代码围栏' }
  const lines = block.code.split('\n')
  const reported = message.match(/\bline\s*[:=]?\s*(\d+)/i)
  const offset = Math.max(0, Math.min(lines.length - 1, Number(reported?.[1] ?? 1) - 1))
  let target = offset
  let subject = '图表语法'
  if (/no diagram type|unknown diagram/i.test(message)) subject = '图表类型声明'
  else if (/mindmap\b/.test(lines[0])) subject = '根节点和层级缩进'
  else if (/^(?:graph|flowchart)\b/m.test(block.code)) {
    subject = '连线、节点名称和括号'
    // Parsers sometimes report the following line, or the line beyond EOF.
    for (const n of [offset, offset - 1]) {
      if (n < 0) break
      const text = lines[n].replace(/"[^"]*"/g, '').split('%%')[0]
      if (!text.trim()) continue
      const unbalanced = (open: string, close: string) => text.split(open).length !== text.split(close).length
      if (text.includes('"')) subject = '双引号'
      else if (unbalanced('{', '}')) subject = '花括号'
      else if (unbalanced('[', ']')) subject = '方括号'
      else if (unbalanced('(', ')')) subject = '圆括号'
      else if (/(?:-->|==>|-\.->)\s*$/.test(text)) subject = '箭头后面的目标节点'
      else continue
      target = n
      break
    }
  }
  const line = block.startLine + target
  const prefix = count > 1 ? '第 ' + (index + 1) + ' 张 · ' : ''
  return { line, hint: prefix + '检查文档第 ' + line + ' 行附近的' + subject }
}

export interface DiagramRecovery { index: number; count: number; title: string | null; code: string }
const limit = 512 * 1024
const maxBlocks = 8

export function readRecovery(value: unknown): DiagramRecovery[] | undefined {
  if (!Array.isArray(value) || value.length > maxBlocks) return
  let size = 0
  const valid: DiagramRecovery[] = []
  for (const item of value) {
    if (!item || !Number.isSafeInteger(item.index) || !Number.isSafeInteger(item.count) ||
      item.index < 0 || item.index >= item.count || !(item.title === null || typeof item.title === 'string') ||
      typeof item.code !== 'string' || !item.code.trim() || /^ {0,3}(?:```|~~~)/m.test(item.code)) return
    const { index, count, title, code } = item
    size += code.length + (title?.length ?? 0)
    if (size > limit) return
    valid.push({ index, count, title, code })
  }
  return valid.length ? valid : undefined
}

export function matchingRecovery(entries: DiagramRecovery[] | undefined, block: MermaidBlock | null, index: number, count: number) {
  return entries?.find(item => item.index === index && item.count === count && item.title === block?.title)
}

// Only carry an already uploaded block from this exact remote document.
// Local history, unshared drafts, annotations from other docs and credentials
// must never be added to a DAV payload by recovery.
export async function draftPayload(
  local: string, remote: { code: string; recovery?: DiagramRecovery[] },
  valid: (code: string) => Promise<boolean>,
) {
  const current = JSON.parse(local)
  const previous = extractMermaidBlocks(remote.code)
  const blocks = extractMermaidBlocks(current.code)
  if (blocks.length !== previous.length) return local
  const recovery: DiagramRecovery[] = []
  let checked = 0
  for (const [index, block] of blocks.entries()) {
    const old = previous[index]
    if (old.title !== block.title || old.code.length > limit || block.code.length > limit) continue
    const saved = matchingRecovery(remote.recovery, block, index, blocks.length)
    if (block.code === old.code) {
      if (saved) recovery.push(saved)
    } else if (checked++ < maxBlocks && !await valid(block.code)) {
      const code = await valid(old.code) ? old.code : saved?.code
      if (code) recovery.push({ index, count: blocks.length, title: block.title, code })
    }
  }
  return readRecovery(recovery) ? JSON.stringify({ ...current, recovery }, null, 2) : local
}
