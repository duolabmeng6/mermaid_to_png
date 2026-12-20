import { createDocumentLock } from '../utils/documentLock'
import { sameLink, type DavLink } from '../utils/davSyncState'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, toRaw, watch, type Ref } from 'vue'
import { BACKUP_KEY, LIBRARY_KEY, MAX_DOCUMENT_FILE_BYTES, MAX_SOURCE_LENGTH, createWorkDocument,
  importWorkDocument, withRevision, LibraryConflict, parseBackup, parseLibrary, saveLibrary, serializeWorkDocument, availableTitle, documentTitle, validateLibrary,
  type DocumentContent, type DocumentLibrary, type WorkDocument } from '../utils/workDocuments'
import { documentTemplates } from '../data/examples'
import { saveBlob } from '../utils/exportDiagram'
import { DOCUMENT_EXTENSION, LIBRARY_EXTENSION, MAX_LIBRARY_BYTES, importLibrary, libraryFileName,
  parseLibraryFile, serializeLibraryFile, type ImportMode, type LibraryFile } from '../utils/libraryFile'

type SyncEdit =
  | { kind: 'ack'; link: DavLink; sent: string }
  | { kind: 'pull'; link: DavLink; expected: string; incoming: WorkDocument; keepBoth: boolean }
  | { kind: 'auto'; enabled: boolean }
  | { kind: 'unlink' }

function unlinked(doc: WorkDocument) {
  const { sync: _, ...local } = toRaw(doc)
  return local
}

export function useWorkDocuments(
  content: Readonly<Ref<DocumentContent>>, disabled: Readonly<Ref<boolean>>, load: (doc: WorkDocument) => void,
) {
  const library = ref<DocumentLibrary>({ version: 1, activeId: '', documents: [] })
  const findDocument = (id: string) => library.value.documents.find(item => item.id === id)
  const active = computed(() => findDocument(library.value.activeId))
  const status = ref('正在读取文档…')
  const fileInput = ref<HTMLInputElement | null>(null)
  const importing = ref(false)
  const pending = ref(0)
  const writing = computed(() => pending.value > 0)
  const temporary = ref(false)
  const confirmedInOtherTab = shallowRef<string[]>([])
  const temporaryNotice = '浏览器禁止本地存储，文档只在本页保留。离开前请导出全部文档。'
  let timer: number | undefined
  let ready = false
  let disposed = false
  let storageConflict = ''
  let expectedStored: string | null = null
  const saved = ref(false)
  let validSnapshot = false

  const conflictMessage = '其他标签页已修改文档，请先导出当前文档备份，再刷新以同步。'

  function matchesEditor(doc: WorkDocument) {
    const { code, settings } = content.value
    return doc.code === code && JSON.stringify(doc.settings) === JSON.stringify(settings)
  }
  function capture() {
    const current = active.value
    if (!current || matchesEditor(current)) return false
    const { code, settings } = content.value
    saved.value = false
    // Vue can wrap settings and nodeSizing separately. Copy only those two levels,
    // never encode the whole source string on each keystroke.
    current.code = code
    current.settings = { ...settings, nodeSizing: { ...settings.nodeSizing } }
    current.updatedAt = new Date().toISOString()
    if (current.sync) current.sync.dirty = true
    return true
  }

  function activate(document: WorkDocument) {
    library.value.activeId = document.id
    load(structuredClone(toRaw(document)))
  }

  // Read, verify, back up and publish under one origin-wide lock. Build each
  // edit after acquiring it so typing while waiting cannot lose a change.
  // Queue this tab's work only. A waiting tab may still see the old value
  // while Chrome propagates a large localStorage write across processes.
  let tail = Promise.resolve()
  let lock: ReturnType<typeof createDocumentLock>
  function write<T>(action: () => T, finalSave = false) {
    if (!lock) return action()
    const result = tail.then(() => lock!(() => disposed && !finalSave ? false : action())).catch(error => {
      if (error instanceof LibraryConflict) {
        markConflict()
        return false
      }
      saved.value = false
      status.value = '无法保存文档，请先导出当前内容备份。'
      return false
    })
    tail = result.then(() => {})
    return result
  }
  function edit<Args extends unknown[]>(action: (...args: Args) => boolean | undefined) {
    return (...args: Args) => {
      if (importing.value || disabled.value) return false
      if (!lock) return action(...args)
      pending.value++
      return Promise.resolve(write(() => action(...args))).finally(() => { pending.value-- })
    }
  }

  function persist(next = library.value, purgeTrash = false) {
    window.clearTimeout(timer)
    try {
      if (storageConflict) throw new LibraryConflict()
      if (temporary.value) {
        validateLibrary(next)
        status.value = temporaryNotice
        return true
      }
      expectedStored = saveLibrary(localStorage, next, { source: expectedStored, valid: validSnapshot, purgeTrash })
      validSnapshot = true
      saved.value = true
      status.value = '已保存'
    } catch (error) {
      saved.value = false
      if (error instanceof LibraryConflict) storageConflict ||= conflictMessage
      status.value = storageConflict || (error instanceof DOMException && error.name === 'QuotaExceededError'
        ? '本地保存失败，浏览器存储空间不足。请先导出备份，再清理空间。'
        : '本地保存失败，当前内容仍在内存中，请导出文档备份。')
    }
    return saved.value
  }
  // Publish structural edits only after the browser accepts the snapshot.
  function commit(patch: Partial<DocumentLibrary>, purgeTrash = false) {
    capture()
    // If running from the backup, secure a good primary before pruning it.
    if (purgeTrash && !validSnapshot && !persist()) return false
    const next = { ...library.value, ...patch }
    if (!persist(next, purgeTrash)) return false
    const switching = next.activeId !== library.value.activeId
    library.value = next
    if (switching) activate(active.value!)
    return true
  }
  function selectDocument(id: string, signal?: AbortSignal) {
    if (signal?.aborted || !findDocument(id)) return false
    return id === library.value.activeId || commit({ activeId: id })
  }
  function addDocument(document: WorkDocument, trash = library.value.trash) {
    if (document.sync && library.value.documents.some(doc =>
      doc.sync?.account === document.sync!.account && doc.sync.name === document.sync!.name)) return false
    return commit({ documents: [...library.value.documents, document], activeId: document.id, trash })
  }
  const writeNow = edit(() => {
    capture()
    return persist()
  })
  function saveNow() {
    if (disabled.value || importing.value) return false
    // On restore a saved draft needs no rewrite. A sibling's upload can have
    // committed before its storage event arrives. Reconcile it before sending.
    // The IndexedDB fallback must still check its own generation inside writeNow.
    if ((!lock || window.navigator?.locks) && saved.value && validSnapshot && !writing.value &&
      active.value && matchesEditor(active.value)) {
      try {
        const current = localStorage.getItem(LIBRARY_KEY)
        if (current === expectedStored || (current && acceptConfirmations(current))) return true
      } catch { /* Retain the normal save error and recovery paths below. */ }
    }
    return writeNow()
  }

  // A WebDAV round trip never holds the library lock. Recheck the link and
  // the user's current text *inside* the local write before accepting a reply.
  function applySync(id: string, previous: DavLink | undefined, update: SyncEdit, signal?: AbortSignal) {
    if (signal?.aborted || temporary.value) return false
    capture()
    const doc = findDocument(id)
    if (!doc || !sameLink(doc.sync, previous)) return false
    const all = library.value.documents
    let next: WorkDocument = unlinked(doc)
    let copy: WorkDocument | undefined
    if (update.kind === 'auto') {
      if (!doc.sync) return false
      next.sync = { ...doc.sync, auto: update.enabled }
    } else if (update.kind === 'ack') {
      if (all.some(item => item.id !== id && item.sync?.account === update.link.account &&
        item.sync.name === update.link.name)) return false
      next.sync = { ...update.link, dirty: serializeWorkDocument(doc) !== update.sent }
    } else if (update.kind === 'pull') {
      if (!doc.sync || serializeWorkDocument(doc) !== update.expected) return false
      if (update.keepBoth) {
        copy = createWorkDocument(doc, availableTitle(all, doc.title, ' 本地副本'))
      }
      next = { ...update.incoming, id, sync: update.link, revisions: toRaw(doc).revisions }
    }
    const documents = all.map(item => item.id === id ? next : item)
    const current = library.value.activeId === id
    if (copy) documents.push(copy)
    if (!commit({ documents, activeId: copy && current ? copy.id : library.value.activeId })) return false
    if (current && !copy && update.kind === 'pull') activate(next)
    return true
  }
  function newDocument(title = availableTitle(library.value.documents, '新脑图'), templateId = 'mindmap') {
    const template = documentTemplates.find(item => item.id === templateId)
    if (!template || !title.trim()) return false
    return addDocument(createWorkDocument({
      settings: { ...content.value.settings, layout: 'source',
        theme: template.id === 'mindmap' ? 'business-blue' : content.value.settings.theme },
      code: template.code,
    }, title))
  }
  // Save both versions atomically. A failed write must leave the original in the editor.
  function revise(id: string, expected: string, reason: string, replacement?: string) {
    capture()
    const current = active.value
    if (!current || current.id !== id || current.code !== expected) return false
    const next = withRevision(toRaw(current), reason)
    if (replacement !== undefined) {
      next.code = replacement
      next.updatedAt = new Date().toISOString()
      if (next.sync) next.sync = { ...next.sync, dirty: true }
    }
    if (!commit({ documents: library.value.documents.map(doc => doc.id === id ? next : doc) })) return false
    if (replacement !== undefined) activate(next)
    return true
  }
  function createFromDiagram(code: string, name = 'AI 图表') {
    if (!code.trim()) return false
    return addDocument(createWorkDocument({ code, settings: content.value.settings },
      availableTitle(library.value.documents, name)))
  }
  function duplicate(id = library.value.activeId) {
    capture()
    const document = findDocument(id)
    if (!document) return false
    if (document.code.length > MAX_SOURCE_LENGTH) {
      status.value = '源码超过文档大小上限，请导出源码后拆分。'
      return false
    }
    const base = document.title.replace(/ 副本(?: \d+)?$/, '')
    return addDocument(createWorkDocument(document, availableTitle(library.value.documents, base, ' 副本')))
  }
  function rename(id: string, title: string) {
    const document = findDocument(id)
    if (!document || !title.trim()) return false
    capture()
    const next = documentTitle(title)
    return document.title === next || commit({ documents: library.value.documents.map(item =>
      item.id === id ? { ...toRaw(item), title: next, updatedAt: new Date().toISOString(),
        ...(item.sync ? { sync: { ...item.sync, dirty: true } } : {}) } : item) })
  }
  function exportDocument(id = library.value.activeId) {
    capture()
    const document = findDocument(id) ?? library.value.trash?.find(item => item.id === id)
    if (!document) return
    const name = document.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    if (document.code.length > MAX_SOURCE_LENGTH) {
      saveBlob(new Blob([document.code], {type: 'text/plain;charset=utf-8'}), name + '.txt')
      status.value = '源码超过文档大小上限，已单独导出源码，不包含出图设置。'
      return
    }
    saveBlob(new Blob([serializeWorkDocument(document)], { type: 'application/json' }), name + DOCUMENT_EXTENSION)
  }
  function exportAll(includeTrash = false) {
    capture()
    const source = serializeLibraryFile(library.value, includeTrash)
    saveBlob(new Blob([source], { type: 'application/json' }), libraryFileName() + LIBRARY_EXTENSION)
  }
  function importAll(file: LibraryFile, mode: ImportMode) {
    capture()
    const next = importLibrary(library.value, file.library, mode)
    return next === library.value || commit(next)
  }
  async function importDocument(event: Event, all = false) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return
    importing.value = true
    try {
      if (file.size > (all ? MAX_LIBRARY_BYTES : MAX_DOCUMENT_FILE_BYTES)) {
        throw new Error(all ? '文档库文件超过 64 MiB。' : '文档超过 31 MiB，请拆分后导入。')
      }
      const source = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (all || file.name.endsWith(LIBRARY_EXTENSION)) return parseLibraryFile(source)
      const document = importWorkDocument(source)
      if (!disposed) return await write(() => addDocument(document))
    } catch (error) {
      if (!disposed) return { error: error instanceof SyntaxError || error instanceof TypeError
        ? '文件不是有效 JSON，请选择本工具导出的文件。' : error instanceof Error ? error.message : '导入失败。' }
    } finally { importing.value = false; input.value = '' }
  }
  function removeDocument(id = library.value.activeId) {
    capture()
    const document = findDocument(id)
    if (!document) return
    const { documents, activeId, trash = [] } = library.value
    const items = documents.filter(item => item.id !== id)
    if (!items.length) items.push(createWorkDocument({ ...content.value, code: '' }))
    const next = items[Math.min(documents.indexOf(document), items.length - 1)]
    return commit({ documents: items, trash: [...trash, unlinked(document)], activeId: id === activeId ? next.id : activeId })
  }
  function clearDocuments() {
    capture()
    const { documents, trash = [] } = library.value
    // Keep the same editable starting point as deleting the last document.
    // Commit once so a failed write cannot leave a partially emptied library.
    const blank = createWorkDocument({ ...content.value, code: '' })
    return commit({ documents: [blank], activeId: blank.id, trash: [...trash, ...documents.map(unlinked)] })
  }
  function restoreDocument(id: string) {
    const trash = library.value.trash ?? []
    const document = trash.find(item => item.id === id)
    return !!document && addDocument(document, trash.filter(item => item.id !== id))
  }
  function emptyTrash(id?: string) {
    const trash = library.value.trash ?? []
    if (id !== undefined && !trash.some(item => item.id === id)) return false
    return commit({ trash: id === undefined ? [] : trash.filter(item => item.id !== id) }, true)
  }

  // Restored tabs can finish the same pending upload. Only accept an
  // acknowledgement for an existing link, never a new destination or policy.
  function acceptConfirmations(source: string) {
    if (!saved.value || !validSnapshot || storageConflict || temporary.value || writing.value) return false
    const before = library.value
    if (!before.documents.some(doc => doc.sync?.dirty)) return false
    const next = parseLibrary(source)
    if (before.activeId !== next.activeId || before.documents.length !== next.documents.length ||
      JSON.stringify(before.trash ?? []) !== JSON.stringify(next.trash)) return false
    const confirmed: { local: WorkDocument; link: DavLink }[] = []
    for (const [index, doc] of next.documents.entries()) {
      const local = before.documents[index]
      if (local.id !== doc.id || local.title !== doc.title || local.updatedAt !== doc.updatedAt ||
        local.code !== doc.code || JSON.stringify(local.settings) !== JSON.stringify(doc.settings)) return false
      const pending = local.sync
      const link = doc.sync
      if (sameLink(pending, link) && pending?.dirty === link?.dirty && pending?.syncedAt === link?.syncedAt) continue
      if (!pending?.dirty || !link || link.dirty || pending.account !== link.account ||
        pending.name !== link.name || pending.auto !== link.auto) return false
      confirmed.push({ local, link })
    }
    expectedStored = source
    if (!window.navigator?.locks) lock = createDocumentLock(() => expectedStored)
    for (const { local, link } of confirmed) local.sync = link
    if (confirmed.length) confirmedInOtherTab.value = confirmed.map(({ local }) => local.id)
    return true
  }
  function handleStorage(event: StorageEvent) {
    if (event.key !== LIBRARY_KEY && event.key !== null) return
    if (event.newValue === expectedStored) return
    if (event.key === LIBRARY_KEY && event.newValue) {
      try {
        const current = localStorage.getItem(LIBRARY_KEY)
        if (current && current !== expectedStored && acceptConfirmations(current)) return
      } catch { /* Keep the local draft on unreadable or invalid changes. */ }
    }
    markConflict()
  }
  function markConflict() {
    storageConflict = conflictMessage
    saved.value = false
    window.clearTimeout(timer)
    status.value = conflictMessage
  }
  function flush() {
    if (!ready || temporary.value || storageConflict || (!capture() && saved.value)) return
    window.clearTimeout(timer)
    saved.value = false
    // Never bypass a pending write with an unlocked unload-time snapshot.
    void write(() => saved.value || persist(), true)
  }
  function onVisibilityChange() {
    if (window.document.visibilityState === 'hidden') flush()
  }
  function beforeLeave(event: BeforeUnloadEvent) {
    flush()
    if (writing.value || !saved.value) { event.preventDefault(); event.returnValue = '' }
  }
  watch(content, () => {
    if (!ready || !capture()) return
    if (temporary.value) { status.value = temporaryNotice; return }
    if (storageConflict) { status.value = storageConflict; return }
    status.value = '正在保存…'
    window.clearTimeout(timer)
    timer = window.setTimeout(flush, 600)
  }, { deep: true })

  onMounted(() => {
    let loaded: DocumentLibrary | null = null
    let recovered = false
    try {
      expectedStored = localStorage.getItem(LIBRARY_KEY)
      if (expectedStored !== null) {
        try { loaded = parseLibrary(expectedStored) } catch { /* Try the backup below. */ }
      }
      if (!loaded) {
        const backup = localStorage.getItem(BACKUP_KEY)
        if (backup !== null) {
          loaded = parseBackup(backup)
          recovered = true
        } else if (expectedStored !== null) throw new Error('损坏的文档库')
      }
    } catch (error) {
      // Some browsers deny storage to file:// pages. Keep file-based editing
      // available, without treating a corrupt library or quota failure as a new one.
      if (expectedStored === null && error instanceof DOMException && error.name === 'SecurityError') {
        temporary.value = true
      } else storageConflict = '本地文档损坏或不可读取，请先导出当前文档备份；原始存储未覆盖。'
    }
    if (!temporary.value) lock = createDocumentLock(() => expectedStored)
    if (loaded) {
      library.value = loaded
      activate(active.value!)
      validSnapshot = !recovered
      saved.value = !recovered
      status.value = recovered ? '已从上一次有效备份恢复，请导出文档留存。' : '已保存'
    } else {
      const document = createWorkDocument(content.value, '我的图表')
      library.value = { version: 1, activeId: document.id, documents: [document] }
      activate(document)
      if (storageConflict) status.value = storageConflict
      else void write(() => persist())
    }
    ready = true
    window.document?.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', flush)
    window.addEventListener('beforeunload', beforeLeave)
    window.addEventListener('storage', handleStorage)
  })
  onBeforeUnmount(() => {
    flush()
    disposed = true
    window.document?.removeEventListener('visibilitychange', onVisibilityChange)
    window.clearTimeout(timer)
    window.removeEventListener('pagehide', flush)
    window.removeEventListener('beforeunload', beforeLeave)
    window.removeEventListener('storage', handleStorage)
  })

  const remove = edit(removeDocument)
  return { library, active, status, saved, temporary, confirmedInOtherTab, fileInput, importing, writing, exportDocument, importDocument,
    findDocument, saveNow, applySync: edit(applySync),
    exportAll, importAll: edit(importAll), importRemote: edit((doc: WorkDocument, signal?: AbortSignal) =>
      !signal?.aborted && (!doc.sync || !temporary.value) && addDocument(doc)),
    selectDocument: edit(selectDocument), newDocument: edit(newDocument), createFromDiagram: edit(createFromDiagram), revise: edit(revise), duplicate: edit(duplicate),
    rename: edit(rename), removeDocument: remove, removeCurrent: remove,
    clearDocuments: edit(clearDocuments), restoreDocument: edit(restoreDocument), emptyTrash: edit(emptyTrash) }
}

export type WorkDocuments = ReturnType<typeof useWorkDocuments>
