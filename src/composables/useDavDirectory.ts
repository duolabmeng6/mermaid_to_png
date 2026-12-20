import { shallowRef } from 'vue'
import { davSession, listDav, type DavConnection, type DavEntry, type DavSession } from '../utils/webDav'

export function useDavDirectory() {
  const connection = shallowRef<DavSession>()
  const entries = shallowRef<DavEntry[]>([])
  let readAt = -Infinity

  async function connect(login: DavConnection, signal: AbortSignal) {
    const session = await davSession(login)
    const items = await listDav(session, signal)
    signal.throwIfAborted()
    entries.value = items
    readAt = performance.now()
    connection.value = session
    return session
  }

  function disconnect() {
    connection.value = undefined
    entries.value = []
    readAt = -Infinity
  }

  async function refresh(signal: AbortSignal) {
    const session = connection.value
    if (!session) return
    const items = await listDav(session, signal)
    if (signal.aborted || connection.value !== session) return
    entries.value = items
    readAt = performance.now()
  }

  function invalidate() { readAt = -Infinity }

  return { connection, entries, connect, disconnect, refresh, invalidate,
    isFresh: () => performance.now() - readAt < 10_000 }
}
