import { LIBRARY_KEY, LibraryConflict } from './workDocuments'

// A localStorage change can reach other processes after a transaction ends.
// Compare a generation inside IndexedDB too. Never store document data here.
function transaction<T>(mode: IDBTransactionMode, run: (generation: number, store: IDBObjectStore) => T) {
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
  if (window.navigator?.locks) {
    return <T>(action: () => T) => window.navigator.locks.request(LIBRARY_KEY, { mode: 'exclusive' }, lock => {
      if (!lock) throw new LibraryConflict()
      return action()
    })
  }
  try { if (!window.indexedDB) return } catch { return }
  // Start sampling when the library is loaded, not on the first edit.
  const baseline = transaction('readonly', generation => generation).catch(() => null)
  let expected: number | undefined
  return async <T>(action: () => T) => {
    const initial = await baseline
    if (initial === null) throw new Error('无法读取文档版本')
    return transaction('readwrite', (generation, store) => {
      const before = snapshot()
      // A peer may have finished while we waited. Only rebase one generation
      // when its value is already visible to the synchronous compare-and-save.
      const delta = generation - (expected ?? initial)
      if (delta !== 0 && (delta !== 1 || localStorage.getItem(LIBRARY_KEY) === before)) throw new LibraryConflict()
      const result = action()
      if (snapshot() !== before) {
        expected = generation + 1
        store.put(expected, 0)
      }
      return result
    })
  }
}
