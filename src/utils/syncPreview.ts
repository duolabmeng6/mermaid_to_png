import type { DocumentSettings } from './workDocuments'

// Find one reliable anchor in each version without constructing a quadratic
// diff or mounting megabytes of syntax in a modal. Downloads stay complete.
export function syncPreview(text: string, other: string) {
  let at = 0
  while (at < text.length && text[at] === other[at]) at++
  const unchanged = at === text.length && (at === other.length || other[at] === '\n')
  if (at === other.length && text[at] === '\n') at++
  const start = unchanged || !at ? 0 : text.lastIndexOf('\n', at - 1) + 1
  const lineEnd = unchanged ? 0 : text.indexOf('\n', at)
  const end = lineEnd < 0 ? text.length : lineEnd
  const from = Math.max(0, start - 480)
  const to = from + 8192
  return {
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
  if (settings.background !== other.background) changes.push('背景 ' + backgrounds[settings.background])
  for (const key of Object.keys(sizing) as Array<keyof typeof sizing>) {
    if (settings.nodeSizing[key] !== other.nodeSizing[key]) {
      changes.push(sizing[key] + ' ' + (settings.nodeSizing[key] ?? '默认'))
    }
  }
  return changes.join(' · ')
}
