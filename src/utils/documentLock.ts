import { LIBRARY_KEY, LibraryConflict, localWriteId } from './workDocuments'

// A localStorage change can reach other processes after a transaction ends.
// Compare a generation inside IndexedDB too. Never store document data here.
type Generation = number | string
function transaction<T>(mode: IDBTransactionMode, run: (generation: Generation, store: IDBObjectStore) => T) {
  return new Promise<T>((resolve, reject) => {
    const open = window.indexedDB.open(LIBRARY_KEY, 1)
    open.onupgradeneeded = () => open.result.createObjectStore('writes')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('writes', mode)
        const store = tx.objectStore('writes')
        const request = store.get(0)
        let result: T
        tx.onabort = () => reject(tx.error)
        tx.oncomplete = () => resolve(result)
        request.onsuccess = () => {
          try { result = run(request.result ?? 0, store) }
          catch (error) { reject(error); tx.abort() }
        }
      } catch (error) { reject(error) }
      finally { db.close() }
    }
  })
}

export function createDocumentLock(snapshot: () => string | null) {
  const locks = window.navigator?.locks
  let indexed = false
  try { indexed = !!window.indexedDB } catch { /* Web Locks can still be available. */ }
  if (!indexed && !locks) return
  const baseline = indexed ? transaction('readonly', generation => generation).catch(() => null) : null
  let expected: Generation | undefined

  async function publish<T>(action: () => T): Promise<T> {
    const initial = await baseline
    if (initial === null) {
      if (locks) return action()
      throw new Error('无法读取文档版本')
    }
    // Even with an exclusive Web Lock, storage events may still be in transit
    // from the previous renderer. Never run an edit against an older snapshot.
    for (const delay of [0, 12, 40, 100, 250]) {
      if (delay) await new Promise(resolve => window.setTimeout(resolve, delay))
      const attempt = await transaction('readwrite', (generation, store) => {
        const before = snapshot()
        if (generation !== (expected ?? initial) &&
          generation !== localWriteId(localStorage.getItem(LIBRARY_KEY))) return
        const result = action()
        const after = snapshot()
        expected = generation
        const id = localWriteId(after)
        if (id && after !== before && id !== generation) {
          expected = id
          store.put(id, 0)
        }
        return { result }
      })
      if (attempt) return attempt.result
    }
    throw new LibraryConflict()
  }
  return async <T>(action: () => T): Promise<T> => locks
    ? await locks.request(LIBRARY_KEY, { mode: 'exclusive' }, lock => {
      if (!lock) throw new LibraryConflict()
      return publish(action)
    })
    : publish(action)
}
