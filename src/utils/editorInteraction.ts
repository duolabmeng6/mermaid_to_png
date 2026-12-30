export function isComposingKey(event: Pick<KeyboardEvent, 'isComposing' | 'keyCode'>): boolean {
  // Safari/IME integrations can report keyCode 229 on the final conversion key.
  return event.isComposing || event.keyCode === 229
}

// Focus must scroll a long menu as well as move past disabled items.
export function focusMenu(panel?: HTMLElement | null, event?: KeyboardEvent) {
  const key = event?.key ?? 'Home'
  if (!panel || (event && isComposingKey(event)) || !['Home', 'End', 'ArrowDown', 'ArrowUp'].includes(key)) return
  const items = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:enabled'))
  if (!items.length) return panel.focus({ preventScroll: true })
  event?.preventDefault()
  const current = items.indexOf(document.activeElement as HTMLButtonElement)
  const next = key === 'Home' ? 0 : key === 'End' ? -1 : current + (key === 'ArrowUp' ? -1 : 1)
  items.at(next % items.length)?.focus()
}

export function historyShortcut(event: KeyboardEvent) {
  if (isComposingKey(event) || event.altKey || !(event.metaKey || event.ctrlKey)) return null
  const key = event.key.toLowerCase()
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo'
  return key === 'y' ? 'redo' : null
}

/** Work in the textarea's LF coordinates. An end at column zero excludes that line. */
export function indentSelection(value: string, start: number, end: number, outdent: boolean) {
  if (start === end && !outdent) {
    return { from: start, to: end, text: '  ', start: start + 2, end: end + 2 }
  }
  const from = start ? value.lastIndexOf('\n', start - 1) + 1 : 0
  const last = end > start && value[end - 1] === '\n' ? end - 1 : end
  const nextBreak = value.indexOf('\n', last)
  const to = nextBreak < 0 ? value.length : nextBreak
  const lines = value.slice(from, to).split('\n')
  let shift = 0
  let firstShift = 0
  const text = lines.map((line, index) => {
    const edited = outdent ? line.replace(/^(?:\t| {1,2})/, '') : '  ' + line
    if (index === 0) firstShift = edited.length - line.length
    shift += edited.length - line.length
    return edited
  }).join('\n')
  const lastStart = from + text.lastIndexOf('\n') + 1
  return {
    from, to, text,
    start: start === from ? from : Math.max(from, start + firstShift),
    end: Math.max(lastStart, end + shift),
  }
}

export interface HistoryNodeAnchor { id: string; label: string; mindmap: boolean }
export function resolveHistoryNode(anchor: HistoryNodeAnchor, nodes: Array<{ id: string; label: string }>): string | null {
  if (!anchor.mindmap) return nodes.some(node => node.id === anchor.id) ? anchor.id : null
  // Mermaid mindmap IDs are positional. Never focus a different node merely
  // because it inherited the old position after an insertion/reorder/deletion.
  const matches = nodes.filter(node => node.label === anchor.label)
  return matches.length === 1 ? matches[0].id : null
}

/** One character (possibly a surrogate pair) inserted, removed or replaced. */
export function isSmallEdit(previous: string | undefined, next: string): boolean {
  if (!previous || previous === next || Math.abs(previous.length - next.length) > 2) return false
  let start = 0
  while (previous[start] === next[start]) start++
  const suffix = Math.max(previous.length, next.length) - start - 2
  return suffix <= 0 || previous.endsWith(next.slice(-suffix))
}

/** Textareas and the Mermaid parser work in LF coordinates. Reuse the original
 * separators by row, aligning the unchanged suffix after a line insertion/deletion. */
export function preserveLineEndings(original: string, text: string) {
  if (!original.includes('\r') || !text.includes('\n')) return text
  if (!original.includes('\n')) return text.replaceAll('\n', '\r')
  if (!/\r(?!\n)|(?<!\r)\n/.test(original)) return text.replaceAll('\n', '\r\n')

  const endings = original.match(/\r\n?|\n/g)!
  const rows = text.split('\n')
  const shift = endings.length + 1 - rows.length
  let suffix = rows.length
  if (shift) {
    const old = original.split(/\r\n?|\n/)
    while (suffix && rows[suffix - 1] === old[suffix - 1 + shift]) suffix--
  }
  for (let i = 0; i < rows.length - 1; i++) {
    const index = i >= suffix ? i + shift : Math.min(i, suffix + shift - 1)
    const ending = endings[index] ?? endings[0]
    // Removing the text between CR and LF must not merge two lines into one.
    const merge = !rows[i] && ending === '\n' && rows[i - 1]?.endsWith('\r')
    rows[i] += merge ? '\r\n' : ending
  }
  return rows.join('')
}

/** Optional tools should never compete for bandwidth on a constrained connection. */
export function canPrepare() {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  return !document.hidden && !connection?.saveData && !connection?.effectiveType?.endsWith('2g')
}

export function whenIdle(prepare: () => void, delay = 0) {
  let id: number | undefined
  const run = () => { id = window.requestIdleCallback?.(() => { if (canPrepare()) prepare() }) }
  const timer = delay ? window.setTimeout(run, delay) : run()
  return () => {
    if (timer) clearTimeout(timer)
    if (id !== undefined) window.cancelIdleCallback(id)
  }
}
