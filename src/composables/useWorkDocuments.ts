import type { InjectionKey } from 'vue'
import { diagramRef, followLinkEdits, linkTarget, resolveDiagram, validLink, type DiagramRef, type DocumentLink } from '../utils/documentLinks'
import { extractMermaidBlocks } from '../utils/extractMermaidBlocks'
import { plainDiagram } from '../utils/plainDiagram'
import { assistantDocumentTitle, mindmapTitle } from '../utils/diagramTitle'
import { draftForDiagram, validSopDraft, type SopDraft } from '../utils/sopDraft'
import { validScenario, type FlowScenario } from '../utils/flowScenario'
import { renderMermaidDiagram } from './useMermaidRenderer'
import { readRecovery, type DiagramRecovery } from '../utils/diagramIssue'
import { sharingOptions, type SharingOptions } from '../utils/documentSharing'
import { copyTitle, isSourceFile, matchingDocument, readDocumentFile, sameDocumentContent } from '../utils/documentImport'
import { mergeNotice, mergeWorkflow } from '../utils/libraryWorkflow'
import { createDocumentLock } from '../utils/documentLock'
import { sameLink, type DavLink, type UploadReceipt } from '../utils/davSyncState'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, toRaw, watch, type Ref } from 'vue'
import { BACKUP_KEY, LIBRARY_KEY, MAX_DOCUMENT_FILE_BYTES, MAX_SOURCE_LENGTH, createWorkDocument,
  withRevision, LibraryConflict, readSettings, parseBackup, parseLibrary, saveLibrary, serializeWorkDocument, availableTitle, documentTitle, validateLibrary,
  type DocumentContent, type DocumentLibrary, type EditorDocument, type WorkDocument } from '../utils/workDocuments'
import { documentTemplates } from '../data/examples'
import { saveBlob } from '../utils/exportDiagram'
import { DOCUMENT_EXTENSION, LIBRARY_EXTENSION, MAX_LIBRARY_BYTES, importLibrary, libraryFileName,
  parseLibraryFile, serializeLibraryFile, type ImportMode, type LibraryFile } from '../utils/libraryFile'

const TAB_DOCUMENT = LIBRARY_KEY + ':selected'
type TabConflict = { source: string; other?: WorkDocument }

type SyncEdit =
  | { kind: 'ack'; link: DavLink; sent: string; pendingUpload?: string }
  | { kind: 'cancelUpload'; account: string }
  | { kind: 'created'; account: string; pendingUpload?: string; receipt: UploadReceipt }
  | { kind: 'pull'; link: DavLink; expected: string; incoming: WorkDocument; keepBoth: boolean }
  | { kind: 'auto'; enabled: boolean }
  | { kind: 'confirmEmpty' }
  | { kind: 'unlink' }

function unlinked(doc: WorkDocument) {
  const { sync: _, restoreHint: _hint, pendingUpload: _upload, uploadReceipt: _receipt, ...local } = toRaw(doc)
  return local
}

// Only conflict recovery carries local workflows. Remap links to another
// diagram in this draft so they never open the other side of the conflict.
function conflictCopy(doc: WorkDocument, documents: WorkDocument[], suffix: string, content: DocumentContent = doc) {
  const local = toRaw(doc)
  const copy = createWorkDocument(content, availableTitle(documents, local.title, suffix))
  const ids = new Map(local.links?.map(({ target }) => [target, target]))
  ids.set(local.id, copy.id)
  return mergeWorkflow(copy, local, ids)
}

function trashed(doc: WorkDocument) {
  return doc.sync ? { ...unlinked(doc), restoreHint: toRaw(doc.sync) } : doc.pendingUpload ? unlinked(doc) : toRaw(doc)
}

export function useWorkDocuments(
  content: Readonly<Ref<DocumentContent>>, disabled: Readonly<Ref<boolean>>, load: (doc: EditorDocument, external: boolean) => void,
  deferSample = false,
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
  const sampleId = ref('')
  let ready = false
  let disposed = false
  let storageConflict = ''
  let expectedStored: string | null = null
  const saved = ref(false)
  let validSnapshot = false

  const tabConflict = shallowRef<TabConflict>()
  const conflictMessage = '其他标签页已修改文档，本页内容已暂停写入。'

  function matchesEditor(doc: WorkDocument) {
    const { code, settings } = content.value
    return doc.code === code && JSON.stringify(doc.settings) === JSON.stringify(settings)
  }
  function protectReplacement() {
    const doc = active.value
    if (doc?.code.trim()) doc.revisions = withRevision(toRaw(doc), '整篇替换前').revisions
  }
  function followTitle(doc: WorkDocument, code: string, suggestion?: string) {
    if (doc.titleMode !== 'auto' || doc.sync || doc.pendingUpload || doc.uploadReceipt || doc.restoreHint) return
    const label = suggestion && /^(我的图表|未命名文档)(?: \d+)?$/.test(doc.title) ? suggestion : mindmapTitle(code)
    if (!label || label === '中心主题' || label === doc.title || label === mindmapTitle(doc.code)) return
    doc.title = availableTitle(library.value.documents.filter(item => item.id !== doc.id), label)
  }
  function capture() {
    const current = active.value
    if (!current || matchesEditor(current)) return false
    const { code, settings } = content.value
    if (sampleId.value === current.id && !current.titleMode && (!code.trim() || code.includes('mindmap') || plainDiagram(code))) current.titleMode = 'auto'
    sampleId.value = ''
    saved.value = false
    // Vue can wrap settings and nodeSizing separately. Copy only those two levels,
    // never encode the whole source string on each keystroke.
    if (current.code !== code) {
      followTitle(current, code)
      followLinkEdits(toRaw(current), code)
      if (!code.trim() && current.code.trim()) {
        current.revisions = withRevision(toRaw(current), '清空前').revisions
        if (current.sync) current.sync.holdEmpty = true
      } else if (current.sync && code.trim()) delete current.sync.holdEmpty
    }
    current.code = code
    current.settings = { ...settings, nodeSizing: { ...settings.nodeSizing } }
    current.updatedAt = new Date().toISOString()
    if (current.sync) current.sync.dirty = true
    return true
  }

  function activate({ id, code, settings }: EditorDocument, external = false) {
    // Merged workflow metadata can contain reactive objects. The editor only
    // needs its own copy of the settings, never a clone of the entire record.
    library.value.activeId = id
    try { sessionStorage.setItem(TAB_DOCUMENT, id) } catch { /* Optional per-tab preference. */ }
    load({ id, code, settings: readSettings(settings) }, external)
  }

  // Read, verify, back up and publish under one origin-wide lock. Build each
  // edit after acquiring it so typing while waiting cannot lose a change.
  // Queue this tab's work only. A waiting tab may still see the old value
  // while Chrome propagates a large localStorage write across processes.
  let tail = Promise.resolve()
  let lock: ReturnType<typeof createDocumentLock>
  function write<T>(action: () => T, finalSave = false, resolving = false) {
    function run() {
      if (disposed && !finalSave) return false
      if (!resolving && validSnapshot && !storageConflict) {
        const current = localStorage.getItem(LIBRARY_KEY)
        if (current !== expectedStored && !(current && acceptSnapshot(current, false))) {
          markConflict()
          return false
        }
      }
      return action()
    }
    if (!lock) return run()
    const result = tail.then(() => lock!(run)).catch(error => {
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
  function edit<Args extends unknown[]>(action: (...args: Args) => boolean | undefined, background = false) {
    return (...args: Args) => {
      if (importing.value || disabled.value) return false
      // Maintenance still queues under the same lock and checks the current
      // draft. Disabling controls between pointerdown and click loses input.
      if (!lock || background) return write(() => action(...args))
      pending.value++
      return Promise.resolve(write(() => action(...args))).finally(() => { pending.value-- })
    }
  }

  function persist(next = toRaw(library.value), purgeTrash = false) {
    window.clearTimeout(timer)
    try {
      if (storageConflict) throw new LibraryConflict()
      if (temporary.value) {
        validateLibrary(next)
        status.value = temporaryNotice
        return true
      }
      expectedStored = saveLibrary(localStorage, next, { source: expectedStored, valid: validSnapshot, purgeTrash })
      sampleId.value = ''
      validSnapshot = true
      saved.value = true
      status.value = '已保存'
    } catch (error) {
      saved.value = false
      if (error instanceof LibraryConflict && !storageConflict) markConflict()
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
    // Keep one plain snapshot under Vue's reactive wrapper. Iterating a
    // reactive list during a structural edit can copy proxies into a new array.
    const next = { ...toRaw(library.value), ...patch }
    if (patch.documents) next.documents = toRaw(patch.documents).map(toRaw)
    if (patch.trash) next.trash = toRaw(patch.trash).map(toRaw)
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
        if (current === expectedStored || (current && acceptSnapshot(current, false))) return true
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
    if (update.kind === 'cancelUpload') {
      if (!doc.pendingUpload || doc.pendingUpload !== update.account) return false
    } else if (update.kind === 'created') {
      if (doc.sync || doc.pendingUpload !== update.pendingUpload || doc.pendingUpload && doc.pendingUpload !== update.account) return false
      next.pendingUpload = update.account
      next.uploadReceipt = update.receipt
    } else if (update.kind === 'confirmEmpty') {
      if (!doc.sync?.holdEmpty || doc.code.trim() || active.value !== doc) return false
      next.sync = { ...doc.sync }
      delete next.sync.holdEmpty
    } else if (update.kind === 'auto') {
      if (!doc.sync) return false
      next.sync = { ...doc.sync, auto: update.enabled }
    } else if (update.kind === 'ack') {
      if (doc.pendingUpload !== update.pendingUpload || doc.pendingUpload && doc.pendingUpload !== update.link.account) return false
      if (doc.uploadReceipt && (doc.uploadReceipt.name !== update.link.name || doc.uploadReceipt.digest !== update.link.digest)) return false
      if (all.some(item => item.id !== id && item.sync?.account === update.link.account &&
        item.sync.name === update.link.name)) return false
      next.sync = { ...update.link, dirty: serializeWorkDocument(doc) !== update.sent }
      // The user may have cleared the editor during the very first upload.
      if (next.sync.dirty && !doc.code.trim() && (doc.sync?.holdEmpty || !previous && JSON.parse(update.sent).code.trim())) {
        next.sync.holdEmpty = true
      }
    } else if (update.kind === 'pull') {
      if (!doc.sync || serializeWorkDocument(doc) !== update.expected) return false
      if (update.keepBoth) copy = conflictCopy(doc, all, ' 本地副本')
      const local = toRaw(doc)
      const revisions = doc.code !== update.incoming.code && doc.code.trim() && local.revisions?.[0]?.code !== doc.code
        ? withRevision(local, '同步更新前').revisions : local.revisions
      // Server documents never own the local navigation graph or rehearsals.
      const metadata = { ...local }
      followLinkEdits(metadata,update.incoming.code)
      next = { ...update.incoming, id, sync: update.link, revisions, links: metadata.links, scenarios: local.scenarios, sopDrafts: metadata.sopDrafts }
    }
    const documents = all.map(item => item.id === id ? next : item)
    const current = library.value.activeId === id
    if (copy) documents.push(copy)
    if (!commit({ documents, activeId: copy && current ? copy.id : library.value.activeId })) return false
    if (current && !copy && update.kind === 'pull') activate(next, true)
    return true
  }
  // Recording a remote acknowledgement only changes local metadata. It must
  // still take the write lock, but it must not disable an unrelated button
  // between pointerdown and click or be discarded while a ZIP is exporting.
  const editSync = edit(applySync)
  function recordSync(...args: Parameters<typeof applySync>) {
    const { kind } = args[2]
    return kind === 'created' || kind === 'ack' ? write(() => applySync(...args)) : editSync(...args)
  }

  // Re-check the source under the write lock. Only recovery also works in a temporary tab.
  function localCopy(id: string, expected: string, recovery = false) {
    capture()
    const doc = findDocument(id)
    if (doc?.code === expected && (recovery || !temporary.value)) return { ...toRaw(doc) }
  }

  // Commit local metadata (including a new child) atomically. If it doesn't fit,
  // keep the original metadata and save the user's pending edits on their own.
  function saveLocal(next: WorkDocument, child?: WorkDocument) {
    const documents = library.value.documents.map(d => d.id === next.id ? next : d)
    if (child) documents.push({ ...child, title: availableTitle(documents, child.title) })
    if (commit({ documents })) return true
    if (!storageConflict) persist()
    return false
  }

  const updateLink = edit((id: string, expected: string, previous: DocumentLink | undefined, link?: DocumentLink, child?: WorkDocument) => {
    const next = localCopy(id, expected)
    if (!next || next.id !== active.value?.id) return false
    const items = next.links ?? []
    if (previous && !items.some(old => old.id === previous.id && JSON.stringify(old) === JSON.stringify(previous))) return false
    const remaining = items.filter(old => old.id !== previous?.id)
    if (child && (!link || child.id !== link.target || findDocument(child.id) || !child.code.trim())) return false
    if (link) {
      if (!validLink(link)) return false
      const target = linkTarget(child ?? findDocument(link.target),link)
      const blocks = extractMermaidBlocks(expected)
      const index = resolveDiagram(blocks,link.diagram)
      if (!target || index < 0 || (link.target === id && index === target.index) ||
        remaining.some(old => old.key === link.key && resolveDiagram(blocks,old.diagram) === index)) return false
      remaining.push(structuredClone(toRaw(link)))
    } else if (!previous) return false
    if (remaining.length) next.links = remaining
    else delete next.links
    return saveLocal(next, child)
  })

  // Keep a separate, revision-checked local draft for each diagram. Never
  // mark the document dirty for WebDAV when only the SOP has changed.
  const updateSopDraft = edit((id: string, expected: string, diagram: number, previous?: string, draft?: SopDraft) => {
    const next = localCopy(id, expected)
    if (!next) return false
    const blocks = extractMermaidBlocks(expected)
    const current = draftForDiagram(next.sopDrafts, blocks, diagram)
    if (!blocks[diagram] || current?.id !== previous || (draft &&
        (!validSopDraft(draft) || resolveDiagram(blocks, draft.diagram) !== diagram))) return false
    const items = (next.sopDrafts ?? []).filter(item => item.id !== previous)
    if (draft) items.push(draft)
    if (items.length) next.sopDrafts = items
    else delete next.sopDrafts
    return saveLocal(next)
  }, true)

  // Keep rehearsal paths under the document write lock, out of sync payloads
  // and revision history. Purging the document also removes its scenarios.
  const updateScenario = edit((id: string, expected: string, change: FlowScenario | string, replace?: FlowScenario) => {
    const next = localCopy(id, expected)
    if (!next) return false
    const items = next.scenarios ?? []
    if (typeof change === 'string') {
      next.scenarios = items.filter(item => item.id !== change)
      if (next.scenarios.length === items.length) return false
      if (!next.scenarios.length) delete next.scenarios
    } else if (replace) {
      const index = items.findIndex(item => item.id === replace.id)
      if (index < 0 || JSON.stringify(items[index]) !== JSON.stringify(replace) || !validScenario(change) ||
        change.id !== replace.id || change.diagram !== replace.diagram || change.name !== replace.name) return false
      next.scenarios = items.map((item, i) => i === index ? change : item)
    } else {
      if (!validScenario(change) || items.some(item => item.id === change.id || (item.diagram === change.diagram && item.name === change.name))) return false
      next.scenarios = [change, ...items]
    }
    return saveLocal(next)
  })

  // A recovery copy is local metadata; it does not set sync.dirty.
  function rememberRecovery(id: string, expected: string, item: DiagramRecovery) {
    const next = localCopy(id, expected, true)
    if (!next || next.id !== active.value?.id) return false
    const other = (next.recovery ?? []).filter(old => old.index !== item.index)
    const recovery = readRecovery(item.code ? [item, ...other].slice(0, 8) : other)
    if (item.code && !recovery) return false
    if (recovery) next.recovery = recovery
    else delete next.recovery
    return saveLocal(next)
  }

  function isUneditedSample() {
    return !!sampleId.value && sampleId.value === active.value?.id && !expectedStored &&
      library.value.documents.length === 1 && matchesEditor(active.value)
  }
  // The welcome canvas is editable but is not part of the library until saved.
  const listedLibrary = computed(() => isUneditedSample() ? { ...library.value, documents: [] } : library.value)
  function addNew(doc: WorkDocument, pendingUpload?: string) {
    if (pendingUpload && !temporary.value) doc.pendingUpload = pendingUpload
    capture()
    if (isUneditedSample())
      return commit({ documents: [doc], activeId: doc.id })
    return addDocument(doc)
  }
  function newDocument(title?: string, templateId = 'mindmap', account?: string, autoTitle = title === undefined) {
    const template = documentTemplates.find(item => item.id === templateId)
    const name = title ?? availableTitle(library.value.documents, '新脑图')
    if (!template || !name.trim()) return false
    const doc = createWorkDocument({
      settings: { ...content.value.settings, layout: 'source',
        theme: template.id === 'mindmap' ? 'business-blue' : content.value.settings.theme },
      code: template.code,
    }, name)
    if (!autoTitle) doc.titleMode = 'manual'
    else if (!account && (templateId === 'mindmap' || templateId === 'blank')) doc.titleMode = 'auto'
    return addNew(doc, account)
  }
  // Save both versions atomically. A failed write must leave the original in the editor.
  function revise(id: string, expected: string, reason: string, replacement?: string, suggestion?: string) {
    capture()
    const current = active.value
    if (!current || current.id !== id || current.code !== expected) return false
    const next = withRevision(toRaw(current), reason)
    if (replacement !== undefined) {
      followTitle(next, replacement, suggestion)
      followLinkEdits(next,replacement)
      next.code = replacement
      next.updatedAt = new Date().toISOString()
      if (next.sync) {
        next.sync = { ...next.sync, dirty: true }
        delete next.sync.holdEmpty
      }
    }
    if (!commit({ documents: library.value.documents.map(doc => doc.id === id ? next : doc) })) return false
    if (replacement !== undefined) activate(next)
    return true
  }
  function createFromDiagram(code: string, name = assistantDocumentTitle(code), options: {
    account?: string; settings?: DocumentContent['settings']; sop?: SopDraft['rows']
  } = {}) {
    if (!code.trim()) return false
    const settings = options.settings ?? content.value.settings
    const doc = createWorkDocument({ code, settings }, availableTitle(library.value.documents, name))
    if (options.sop?.length) doc.sopDrafts = [{
      id: crypto.randomUUID(), diagram: diagramRef(extractMermaidBlocks(code), 0), purpose: '', rows: options.sop,
    }]
    return addNew(doc, options.account)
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
    if (document.title === next && document.titleMode !== 'auto') return true
    return commit({ documents: library.value.documents.map(item =>
      item.id === id ? { ...toRaw(item), title: next, titleMode: 'manual', updatedAt: new Date().toISOString(),
        ...(item.sync ? { sync: { ...item.sync, dirty: true } } : {}) } : item) })
  }
  const exportReview = shallowRef<{ doc: WorkDocument; options: SharingOptions }>()
  function exportDocument(id = library.value.activeId) {
    capture()
    const document = findDocument(id) ?? library.value.trash?.find(item => item.id === id)
    if (!document) return
    const options = sharingOptions(document.code)
    if (options) {
      exportReview.value = { doc: { ...toRaw(document) }, options }
      return
    }
    downloadDocument(document)
  }
  function confirmExport(share: boolean) {
    const review = exportReview.value
    if (!review || (share && review.options.code === null)) return
    const { doc, options } = review
    downloadDocument(share ? { ...doc, title: documentTitle(doc.title, ' 分享副本'), code: options.code! } : doc)
    exportReview.value = undefined
  }
  function downloadDocument(document: WorkDocument) {
    const name = document.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    if (document.code.length > MAX_SOURCE_LENGTH) {
      saveBlob(new Blob([document.code], {type: 'text/plain;charset=utf-8'}), name + '.txt')
      status.value = '源码超过文档大小上限，已单独导出源码，不包含出图设置。'
      return
    }
    saveBlob(new Blob([serializeWorkDocument(document)], { type: 'application/json' }), name + DOCUMENT_EXTENSION)
  }
  function exportAll(includeTrash = false, includeWorkflow = false, includeDrafts = false) {
    capture()
    const source = serializeLibraryFile(toRaw(library.value), includeTrash, includeWorkflow, includeDrafts)
    saveBlob(new Blob([source], { type: 'application/json' }), libraryFileName() + LIBRARY_EXTENSION)
  }
  function importAll(file: LibraryFile, mode: ImportMode, report?: (message: string) => void) {
    capture()
    const local = toRaw(listedLibrary.value)
    const next = importLibrary(local, toRaw(file.library), mode)
    if (next !== local && !commit(next)) return false
    report?.(mode === 'replace' ? '已替换本地文档' : mergeNotice(local, next))
    return true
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
      if (!all && /\.(?:csv|tsv|xlsx)$/i.test(file.name)) return { table: file }
      if (!all && /\.(?:jpe?g|webp)$/i.test(file.name)) return { screenshot: file }
      const bytes = await file.arrayBuffer()
      const png = !all && /\.png$/i.test(file.name)
      let source: string
      try { source = png ? '' : new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
      catch { throw new Error('文件不是有效的 UTF-8 文本，请检查源码或 JSON 编码。') }
      if (all || file.name.toLowerCase().endsWith(LIBRARY_EXTENSION)) return parseLibraryFile(source)
      const incoming = png ? (await import('../utils/editablePng')).embeddedPng(new Uint8Array(bytes))
        : readDocumentFile(file.name, source)
      if (!incoming) return { screenshot: file }
      if (png || /\.(?:svg|html)$/i.test(file.name)) {
        const { theme, layout, nodeSizing } = incoming.settings
        try { await renderMermaidDiagram(incoming.code, theme, layout, nodeSizing) }
        catch { throw new Error('图片中的源码无法渲染，当前文档已保留。') }
      }
      if (!disposed) return await write(() => {
        capture()
        const local = listedLibrary.value.documents
        const sourceOnly = isSourceFile(file.name)
        const matching = matchingDocument(local, incoming, sourceOnly)
        if (matching) return { matching, incoming, sourceOnly }
        const title = availableTitle(local, incoming.title)
        return addNew({ ...incoming, title })
      })
    } catch (error) {
      if (!disposed) return { error: error instanceof SyntaxError || error instanceof TypeError
        ? '文件不是有效 JSON，请选择本工具导出的文件。' : error instanceof Error ? error.message : '导入失败。' }
    } finally { importing.value = false; input.value = '' }
  }
  function resolveImport(incoming: WorkDocument, existing: string, copy: boolean, sourceOnly: boolean) {
    capture()
    if (copy) return addDocument({ ...incoming, title: copyTitle(library.value.documents, incoming) })
    const doc = findDocument(existing)
    return !!doc && sameDocumentContent(doc, incoming, sourceOnly) && selectDocument(existing)
  }
  function removeDocument(id = library.value.activeId) {
    capture()
    const document = findDocument(id)
    if (!document) return
    const { documents, activeId, trash = [] } = library.value
    const items = documents.filter(item => item.id !== id)
    if (!items.length) items.push(createWorkDocument({ ...content.value, code: '' }))
    const next = items[Math.min(documents.indexOf(document), items.length - 1)]
    return commit({ documents: items, trash: [...trash, trashed(document)], activeId: id === activeId ? next.id : activeId })
  }
  function clearDocuments() {
    capture()
    const { documents, trash = [] } = library.value
    // Keep the same editable starting point as deleting the last document.
    // Commit once so a failed write cannot leave a partially emptied library.
    const blank = createWorkDocument({ ...content.value, code: '' })
    return commit({ documents: [blank], activeId: blank.id, trash: [...trash, ...documents.map(trashed)] })
  }
  function restoreDocument(id: string) {
    const trash = library.value.trash ?? []
    const document = trash.find(item => item.id === id)
    return !!document && addDocument(document, trash.filter(item => item.id !== id))
  }
  // No remote write. A stale decision, conflicting target or quota failure
  // leaves both versions and the recovery hint intact.
  function resolveRestored(id: string, hint: DavLink, choice?: {
    local: string; link: DavLink; remote: WorkDocument; signal: AbortSignal
  }) {
    capture()
    const doc = active.value
    if (!doc || doc.id !== id || doc.sync || !doc.restoreHint || !sameLink(doc.restoreHint, hint)) return false
    const local: WorkDocument = unlinked(doc)
    const all = library.value.documents
    const documents = all.map(item => item.id === id ? local : item)
    if (choice) {
      const { link, remote, signal } = choice
      if (signal.aborted || temporary.value || serializeWorkDocument(local) !== choice.local ||
        link.account !== hint.account || link.name !== hint.name ||
        all.some(d => d.sync?.account === link.account && d.sync.name === link.name)) return false
      if (serializeWorkDocument(remote) !== choice.local) {
        if (remote.title === local.title) local.title = availableTitle(all, local.title, ' 本地副本')
        documents.push({ ...remote, sync: link })
        return commit({ documents, activeId: remote.id })
      }
      local.sync = link
    }
    return commit({ documents })
  }
  function emptyTrash(id?: string) {
    const trash = library.value.trash ?? []
    if (id !== undefined && !trash.some(item => item.id === id)) return false
    return commit({ trash: id === undefined ? [] : trash.filter(item => item.id !== id) }, true)
  }

  // Selection is per tab. Only the open editor can contain a local draft.
  // Import unrelated peer changes before applying our own operation under the lock.
  function acceptSnapshot(source: string, allowReload: boolean) {
    if (!validSnapshot || !expectedStored || storageConflict || temporary.value) return false
    const local = active.value
    if (!local) return false
    const before = parseLibrary(expectedStored)
    const next = parseLibrary(source)
    const base = before.documents.find(d => d.id === local.id)
    const index = next.documents.findIndex(d => d.id === local.id)
    const incoming = next.documents[index]
    if (!base || !incoming) return false
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
    const unchanged = same(base, incoming)
    const receipt = base.sync?.dirty && incoming.sync && !incoming.sync.dirty
    if (unchanged) {
      next.documents[index] = toRaw(local)
    } else {
      const title = window.document?.querySelector<HTMLInputElement>('.document-title input:focus')
      if (!saved.value || !matchesEditor(local) || (title && title.value !== local.title) ||
        window.document?.querySelector('.inline-node-editor, dialog[open]')) return false
      if (receipt) {
        // A DAV acknowledgement may only advance the remote baseline.
        if (!same(unlinked(base), unlinked(incoming)) || !same(before.trash, next.trash) ||
          base.sync!.account !== incoming.sync!.account || base.sync!.name !== incoming.sync!.name ||
          base.sync!.auto !== incoming.sync!.auto) return false
      } else if (!allowReload || writing.value) return false
    }
    next.activeId = local.id
    expectedStored = source
    library.value = next
    if (!unchanged && !matchesEditor(incoming)) activate(incoming, true)
    if (receipt) confirmedInOtherTab.value = [local.id]
    if (allowReload && !window.navigator?.locks) lock = createDocumentLock(() => expectedStored)
    return true
  }
  function handleStorage(event: StorageEvent) {
    if (event.key !== LIBRARY_KEY && event.key !== null) return
    if (event.newValue === expectedStored) return
    if (event.key === LIBRARY_KEY && event.newValue) {
      try {
        const current = localStorage.getItem(LIBRARY_KEY)
        if (current === expectedStored) { parseLibrary(event.newValue); return }
        if (current && acceptSnapshot(current, true)) return
      } catch { /* Keep the local draft on unreadable or invalid changes. */ }
    }
    markConflict()
  }
  function markConflict() {
    storageConflict = conflictMessage
    saved.value = false
    window.clearTimeout(timer)
    status.value = conflictMessage
    try {
      const source = localStorage.getItem(LIBRARY_KEY)
      if (source && active.value) {
        const other = parseLibrary(source).documents.find(doc => doc.id === active.value!.id)
        tabConflict.value = { source, other }
      }
    } catch { tabConflict.value = undefined }
  }
  async function keepBothTabs(decision: TabConflict) {
    if (pending.value || !active.value || tabConflict.value !== decision) return false
    const local = active.value
    const original = content.value.code
    pending.value++
    if (!window.navigator?.locks) lock = createDocumentLock(() => expectedStored)
    try {
      return await write(() => {
        const source = localStorage.getItem(LIBRARY_KEY)
        if (decision !== tabConflict.value || source !== decision.source || active.value?.id !== local.id ||
            original !== content.value.code) {
          markConflict()
          return false
        }
        const latest = parseLibrary(source)
        const copy = conflictCopy(local, latest.documents, ' 本页副本', content.value)
        latest.documents.push(copy)
        latest.activeId = copy.id
        expectedStored = saveLibrary(localStorage, latest, { source, valid: true })
        storageConflict = ''
        tabConflict.value = undefined
        library.value = latest
        activate(copy)
        saved.value = validSnapshot = true
        status.value = '已保存'
        return true
      }, false, true)
    } finally { pending.value-- }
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
    const firstEdit = !!sampleId.value
    if (!ready || !capture()) return
    if (temporary.value) { status.value = temporaryNotice; return }
    if (storageConflict) { status.value = storageConflict; return }
    status.value = '正在保存…'
    window.clearTimeout(timer)
    if (firstEdit) flush()
    else timer = window.setTimeout(flush, 600)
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
      try {
        const selected = sessionStorage.getItem(TAB_DOCUMENT)
        if (selected && findDocument(selected)) loaded.activeId = selected
      } catch { /* Fall back to the last saved document. */ }
      activate(active.value!)
      validSnapshot = !recovered
      saved.value = !recovered
      status.value = recovered ? '已从上一次有效备份恢复，请导出文档留存。' : '已保存'
    } else {
      const document = createWorkDocument(content.value, '我的图表')
      library.value = { version: 1, activeId: document.id, documents: [document] }
      activate(document)
      if (storageConflict) status.value = storageConflict
      else if (deferSample && !temporary.value) {
        sampleId.value = document.id
        saved.value = true
        status.value = '示例 · 修改后自动保存'
      } else void write(() => persist())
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
  return { library, active, status, updateSopDraft, updateScenario, updateLink, tabConflict, keepBothTabs, saved, temporary, confirmedInOtherTab, fileInput, importing, writing, exportDocument, importDocument,
    exportReview, confirmExport, resolveImport: edit(resolveImport), findDocument, saveNow, protectReplacement, applySync: recordSync, rememberRecovery: edit(rememberRecovery, true),
    exportAll, listedLibrary, importAll: edit(importAll), importRemote: edit((doc: WorkDocument, signal?: AbortSignal) =>
      !signal?.aborted && (!doc.sync || !temporary.value) && addNew(doc)),
    openPage: edit((id: string, page: DiagramRef) => !!linkTarget(findDocument(id),{ target:id,page }) && selectDocument(id)),
    selectDocument: edit(selectDocument), newDocument: edit(newDocument), createFromDiagram: edit(createFromDiagram), revise: edit(revise), duplicate: edit(duplicate),
    rename: edit(rename), removeDocument: remove, removeCurrent: remove,
    clearDocuments: edit(clearDocuments), restoreDocument: edit(restoreDocument), resolveRestored: edit(resolveRestored), emptyTrash: edit(emptyTrash) }
}

export type WorkDocuments = ReturnType<typeof useWorkDocuments>

export const workDocumentsKey: InjectionKey<WorkDocuments> = Symbol('workDocuments')
