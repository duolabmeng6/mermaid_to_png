import type { ChartView } from './batchScope'

export interface EditorSnapshot {
  value: string
  selectionStart: number
  selectionEnd: number
  direction: HTMLTextAreaElement['selectionDirection']
  scrollTop: number
  scrollLeft: number
}

export interface EditorHistory {
  current: EditorSnapshot
  undo: EditorSnapshot[]
  redo: EditorSnapshot[]
}

interface Session extends EditorHistory {
  index: number
  views: Map<number, ChartView>
}

// In memory only. An inactive editor must not pin an entire library of
// undo stacks, or replay changes on top of a revision received while away.
export function editorSessions() {
  const entries = new Map<string, Session>()
  function park(id: string, session: Session) {
    entries.set(id, session)
    let remaining = 4_000_000
    let count = 0
    for (const [key, entry] of [...entries].reverse()) {
      remaining -= entry.current.value.length
      for (const item of [...entry.undo, ...entry.redo]) remaining -= item.value.length
      for (const item of entry.views.values()) remaining -= item.source.length + item.view.length
      if (++count > 8 || remaining < 0) entries.delete(key)
    }
  }
  function take(id: string, value: string) {
    const entry = entries.get(id)
    entries.delete(id)
    return entry?.current.value === value ? entry : undefined
  }
  function prune(ids: string[]) {
    for (const key of entries.keys()) if (!ids.includes(key)) entries.delete(key)
  }
  return { park, take, prune }
}
