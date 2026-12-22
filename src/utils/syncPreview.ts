import type { DocumentSettings } from './workDocuments'

function characterStart(text: string, at: number) {
  const code = text.charCodeAt(at)
  return at > 0 && code >= 0xdc00 && code <= 0xdfff ? at - 1 : at
}

function lineEnd(text: string, at: number) {
  const newline = text.indexOf('\n', at)
  return newline < 0 ? text.length : newline
}

export function syncPreview(text: string, other: string, scope: 'excerpt' | 'full' = 'excerpt') {
  const limit = scope === 'full' ? text.length : 8192
  let start = 0
  let line = 1
  while (start < text.length && text[start] === other[start]) {
    if (text[start] === '\n') line++
    start++
  }
  if (start === text.length && start === other.length) {
    line = start = 0
  } else if (start === other.length && text[start] === '\n') {
    start++
    line++
  } else if (start === text.length && other[start] === '\n') line++
  start = characterStart(text, start)
  let end = line ? lineEnd(text, start) : start
  let otherEnd = line ? lineEnd(other, start) : start
  while (end > start && otherEnd > start && text[end - 1] === other[otherEnd - 1]) {
    end--
    otherEnd--
  }
  if (end !== characterStart(text, end)) end++

  const from = text.length > limit ? characterStart(text, Math.max(0, start - 480)) : 0
  const to = characterStart(text, Math.min(text.length, from + limit))
  return {
    line,
    before: (from ? '…\n' : '') + text.slice(from, start),
    mark: text.slice(start, Math.min(end, to)),
    after: text.slice(end, to) + (text.length > to ? '\n…' : ''),
    clipped: from > 0 || text.length > to,
  }
}

const layoutNames = { source: '跟随代码', horizontal: '横版', vertical: '竖版', radial: '放射状', tree: '树状' }
const backgrounds = { theme: '跟随主题', white: '白色', transparent: '透明' }
const sizing = { width: '文字宽度', padding: '节点留白', fontSize: '字号', nodeSpacing: '节点间距', rankSpacing: '层级间距' }

export function changedSettings(settings: DocumentSettings, other: DocumentSettings) {
  const changes: string[] = []
  if (settings.layout !== other.layout) changes.push('排版 ' + layoutNames[settings.layout])
  if (settings.nodeSizing.engine !== other.nodeSizing.engine) changes.push('排版引擎 ' + (settings.nodeSizing.engine === 'elk' ? 'ELK' : '新版标准'))
  if (settings.nodeSizing.look !== other.nodeSizing.look) changes.push('画风 ' + (settings.nodeSizing.look ? '手绘' : '标准'))
  if (settings.background !== other.background) changes.push('背景 ' + backgrounds[settings.background])
  for (const key of Object.keys(sizing) as Array<keyof typeof sizing>) {
    if (settings.nodeSizing[key] !== other.nodeSizing[key]) {
      changes.push(sizing[key] + ' ' + (settings.nodeSizing[key] ?? '默认'))
    }
  }
  return changes.join(' · ')
}
