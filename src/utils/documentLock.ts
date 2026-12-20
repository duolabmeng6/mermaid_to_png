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
  if (window.navigator?.locks) {
    return <T>(action: () => T) => window.navigator.locks.request(LIBRARY_KEY, { mode: 'exclusive' }, lock => {
      if (!lock) throw new LibraryConflict()
      return action()
    })
  }
  try { if (!window.indexedDB) return } catch { return }
  // Start sampling when the library is loaded, not on the first edit.
  const baseline = transaction('readonly', generation => generation).catch(() => null)
  let expected: Generation | undefined
  return async <T>(action: () => T) => {
    const initial = await baseline
    if (initial === null) throw new Error('无法读取文档版本')
    return transaction('readwrite', (generation, store) => {
      const before = snapshot()
      // The storage event may already have rebased our document while this
      // transaction waited. Accept that snapshot only when the peer's exact
      // write is visible; a stale process must never overwrite a newer write.
      if (generation !== (expected ?? initial) &&
        generation !== localWriteId(localStorage.getItem(LIBRARY_KEY))) throw new LibraryConflict()
      const result = action()
      const after = snapshot()
      expected = generation
      const id = localWriteId(after)
      if (id && after !== before && id !== generation) {
        expected = id
        store.put(id, 0)
      }
      return result
    })
  }
}
