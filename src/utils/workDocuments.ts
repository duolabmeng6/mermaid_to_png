import { validLink, type DocumentLink } from './documentLinks'
import { validSopDraft, type SopDraft } from './sopDraft'
import { validScenario, type FlowScenario } from './flowScenario'
import { unzlibSync, zlibSync } from 'fflate'
import { fromBase64, toBase64 } from './base64'
import { readRecovery, type DiagramRecovery } from './diagramIssue'
import { storedLink, storedReceipt, type DavLink, type UploadReceipt } from './davSyncState'
import { isMermaidTheme } from '../data/themePresets'
import { readDiagramAppearance, type NodeSizing } from './diagramAppearance'
import type { DiagramLayout } from './applyDiagramLayout'
import { pngPaddings, pngScales, type ExportBackground, type MermaidTheme, type PngPadding, type PngScale } from '../types/diagram'

export interface DocumentSettings {
  theme: MermaidTheme
  layout: DiagramLayout
  nodeSizing: NodeSizing
  background: ExportBackground
  pngScale: PngScale
  pngPadding: PngPadding
}
export interface DocumentContent { code: string; settings: DocumentSettings }
export const REVISION_LIMIT = 8
export interface SourceRevision { at: string; reason: string; code: string }
export interface EditorDocument extends DocumentContent { id: string }
export interface WorkDocument extends EditorDocument {
  /** Only new, unnamed local documents follow a mindmap's centre label. */
  titleMode?: 'auto' | 'manual'
  /** Local-only fingerprint for a requested first upload. No address or credentials. */
  pendingUpload?: string
  sopDrafts?: SopDraft[]
  scenarios?: FlowScenario[]
  links?: DocumentLink[]
  /** The server accepted creation. Verify this exact file before linking it. */
  uploadReceipt?: UploadReceipt
  title: string; updatedAt: string; sync?: DavLink; restoreHint?: DavLink; revisions?: SourceRevision[]; recovery?: DiagramRecovery[]
}

// Local source history never enters the document, library export, AI prompt or DAV payload.
export function withRevision(doc: WorkDocument, reason: string) {
  const previous = doc.revisions ?? []
  const entry = { code: doc.code, reason, at: new Date().toISOString() }
  return { ...doc, revisions: [entry, ...previous.filter(item => item.code !== entry.code)].slice(0, REVISION_LIMIT) }
}
export interface DocumentLibrary { version: 1; activeId: string; documents: WorkDocument[]; trash?: WorkDocument[]; emptyCanvas?: string }
export const LIBRARY_KEY = 'mermaid-image-studio:documents:v1'
export const BACKUP_KEY = `${LIBRARY_KEY}:backup`
export const MAX_SOURCE_LENGTH = 5 * 1024 * 1024
// JSON escapes may consume six bytes per UTF-16 unit, plus metadata.
export const MAX_DOCUMENT_FILE_BYTES = 6 * MAX_SOURCE_LENGTH + 1024 * 1024

function fail(): never { throw new Error('文档格式无效或版本不受支持，请选择本工具导出的文档。') }
// Old single-document settings can be partial. Imported documents must match
// the same normalized shape exactly, so an import never silently loses styles.
export function readSettings(value?: Partial<DocumentSettings> | null): DocumentSettings {
  const { theme, layout, nodeSizing, background, pngScale, pngPadding } = value ?? {}
  return {
    theme: isMermaidTheme(theme) ? theme : 'default',
    layout: layout && ['source', 'horizontal', 'vertical', 'radial', 'tree'].includes(layout) ? layout : 'source',
    nodeSizing: readDiagramAppearance(nodeSizing),
    background: background && ['theme', 'white', 'transparent'].includes(background) ? background : 'theme',
    pngScale: pngScale && pngScales.includes(pngScale) ? pngScale : 3,
    pngPadding: pngPadding !== undefined && pngPaddings.includes(pngPadding) ? pngPadding : 32,
  }
}
export function parseDocumentContent(value: unknown): DocumentContent {
  if (!value || typeof value !== 'object') return fail()
  const { code, settings } = value as DocumentContent
  if (typeof code !== 'string' || code.length > MAX_SOURCE_LENGTH || !settings?.nodeSizing) return fail()
  const normalized = readSettings(settings)
  for (const key of Object.keys(normalized) as (keyof DocumentSettings)[]) {
    if (key !== 'nodeSizing' && normalized[key] !== settings[key]) return fail()
  }
  for (const key of Object.keys(normalized.nodeSizing) as (keyof NodeSizing)[]) {
    if (normalized.nodeSizing[key] !== settings.nodeSizing[key]) return fail()
  }
  return { code, settings: normalized }
}
export const MAX_TITLE_LENGTH = 80
export function documentTitle(input: string, suffix = '') {
  const title = input.trim().slice(0, MAX_TITLE_LENGTH - suffix.length)
    .replace(/[\uD800-\uDBFF]$/, '').trimEnd()
  return (title || '未命名文档') + suffix
}

export function flowDocumentTitle(firstStep: string) {
  const step = firstStep.trim()
  if (!step) return '我的流程图'
  const topic = step.match(/报销|请假|退款|采购|入职|离职|出差|付款/)?.[0]
  return (topic || Array.from(step).slice(0, 32).join('')) + '流程图'
}

export function availableTitle(documents: WorkDocument[], name: string, suffix = '') {
  const occupied = new Set(documents.map(item => item.title))
  let title = documentTitle(name, suffix)
  for (let i = 2; occupied.has(title); i++) title = documentTitle(name, suffix + ' ' + i)
  return title
}

let byName: Intl.Collator
export type DocumentSort = 'title' | 'updatedAt'
export function searchDocuments(documents: WorkDocument[], query: string, sort?: DocumentSort, descending = true) {
  const key = query.trim().toLowerCase()
  const matches = key ? documents.filter(item =>
    item.title.toLowerCase().includes(key) || item.code.toLowerCase().includes(key)) : documents
  if (!sort) return matches

  // Read each sort key once, including the timezone in imported timestamps.
  const dir = descending ? -1 : 1
  if (sort === 'updatedAt') return matches.map(doc => ({ doc, time: Date.parse(doc.updatedAt) }))
    .sort((a, b) => dir * (a.time - b.time)).map(item => item.doc)
  const { compare } = byName ??= new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
  return matches.map(doc => ({ doc, title: doc.title }))
    .sort((a, b) => dir * compare(a.title, b.title)).map(item => item.doc)
}

export function createWorkDocument(content: DocumentContent, title = '未命名文档'): WorkDocument {
  return { ...parseDocumentContent(content), id: crypto.randomUUID(), title: documentTitle(title), updatedAt: new Date().toISOString() }
}
export function serializeWorkDocument(document: WorkDocument): string {
  return JSON.stringify({ format: 'mermaid-image-studio-document', version: 1, title: document.title,
    ...parseDocumentContent(document) }, null, 2)
}
export function importWorkDocument(source: string, includeRecovery = false): WorkDocument {
  const value = JSON.parse(source)
  if (!value || value.format !== 'mermaid-image-studio-document' || value.version !== 1 ||
      typeof value.title !== 'string') return fail()
  // Always create a new identity so imports cannot overwrite an existing document.
  const document = createWorkDocument(value, value.title)
  const recovery = includeRecovery && readRecovery(value.recovery)
  if (recovery) document.recovery = recovery
  return document
}
export function parseLibrary(source: string): DocumentLibrary {
  const value = JSON.parse(source)
  const library = validateLibrary(value)
  function history(doc: WorkDocument, index: number, list: WorkDocument[]) {
    // This is an inert, local-only pointer. A restored document never gains
    // a live sync target until the user verifies it against WebDAV.
    const hint = storedLink(list[index].restoreHint)
    if (hint && !list[index].sync) doc.restoreHint = hint
    const mode = list[index].titleMode
    if (mode === 'auto' || mode === 'manual') doc.titleMode = mode
    const recovery = readRecovery(list[index].recovery)
    if (recovery) doc.recovery = recovery
    const links = list[index].links
    if (Array.isArray(links)) doc.links = links.filter(validLink)
    const drafts = list[index].sopDrafts
    if (Array.isArray(drafts)) doc.sopDrafts = drafts.filter(validSopDraft)
    const scenarios = list[index].scenarios
    if (Array.isArray(scenarios)) doc.scenarios = scenarios.filter(validScenario)
    const revisions = list[index].revisions
    if (!Array.isArray(revisions)) return
    doc.revisions = revisions.slice(0, REVISION_LIMIT).filter(item =>
      item && typeof item.code === 'string' && item.code.length <= MAX_SOURCE_LENGTH &&
      typeof item.reason === 'string' && item.reason.length <= 80 &&
      typeof item.at === 'string' && Number.isFinite(Date.parse(item.at)))
      .map(({ code, reason, at }) => ({ code, reason, at }))
  }
  library.documents.forEach((doc, i) => history(doc, i, value.documents))
  library.trash?.forEach((doc, i) => history(doc, i, value.trash))
  const targets = new Set<string>()
  library.documents.forEach((doc, index) => {
    const link = storedLink(value.documents[index].sync)
    if (!link) {
      const account = value.documents[index].pendingUpload
      if (!doc.restoreHint && !value.documents[index].sync && typeof account === 'string' && /^[0-9a-f]{64}$/.test(account)) {
        const receipt = storedReceipt(value.documents[index].uploadReceipt)
        if (value.documents[index].uploadReceipt !== undefined && !receipt) return
        doc.pendingUpload = account
        if (receipt) doc.uploadReceipt = receipt
      }
      return
    }
    const target = link.account + '/' + link.name
    if (targets.has(target)) return
    targets.add(target)
    doc.sync = link
  })
  // Only this editor's explicit local marker can make a blank unlisted. A
  // title, empty source or imported file alone must never hide a document.
  const [doc] = library.documents
  if (value.emptyCanvas === doc.id && library.documents.length === 1 && !doc.code && doc.title === '未命名文档' &&
    Object.keys(value.documents[0]).every(key => ['id', 'title', 'code', 'settings', 'updatedAt'].includes(key)))
    library.emptyCanvas = doc.id
  return library
}
export function validateLibrary(value: DocumentLibrary): DocumentLibrary {
  if (!value || value.version !== 1 || !Array.isArray(value.documents) || !value.documents.length) return fail()
  const ids = new Set<string>()
  if (value.trash !== undefined && !Array.isArray(value.trash)) return fail()
  const parseEntries = (entries: WorkDocument[]) => entries.map((document: WorkDocument) => {
    if (!document || typeof document.id !== 'string' || !document.id || ids.has(document.id) ||
        typeof document.title !== 'string' || !document.title.trim() || document.title.length > MAX_TITLE_LENGTH ||
        typeof document.updatedAt !== 'string' || !Number.isFinite(Date.parse(document.updatedAt))) return fail()
    ids.add(document.id)
    return { ...parseDocumentContent(document), id: document.id, title: document.title, updatedAt: document.updatedAt }
  })
  const documents = parseEntries(value.documents)
  if (!documents.some(document => document.id === value.activeId)) return fail()
  const trash = parseEntries(value.trash ?? [])
  return { version: 1, activeId: value.activeId, documents, trash }
}

// Only the backup can be compressed. Primary storage and exported files stay JSON.
// A synchronous fallback also works in the pagehide handler, where awaiting is unsafe.
export function parseBackup(source: string): DocumentLibrary {
  if (!source.startsWith('z1:')) return parseLibrary(source)
  const header = /^z1:([1-9]\d{0,7}):/.exec(source)
  const length = Number(header?.[1])
  if (!header || length > MAX_DOCUMENT_FILE_BYTES) return fail()
  const packed = fromBase64(source.slice(header[0].length), length)
  const bytes = unzlibSync(packed, { out: new Uint8Array(length + 1) })
  if (bytes.length !== length) return fail()
  // fflate skips the zlib trailer. Check Adler-32 before accepting a recovered document.
  let a = 1, b = 0
  for (const byte of bytes) {
    a = (a + byte) % 65521
    b = (b + a) % 65521
  }
  const trailer = new DataView(packed.buffer, packed.byteOffset + packed.length - 4, 4)
  if (trailer.getUint32(0) !== b * 65536 + a) return fail()
  return parseLibrary(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
}

export class LibraryConflict extends Error {}

// The IndexedDB lock stores only this opaque id. Keep it at the beginning
// so checking a multi-megabyte snapshot never needs a second JSON parse.
const writePrefix = /^\{"localWriteId":"([a-f0-9-]{36})",/
export function localWriteId(snapshot: string | null) {
  return snapshot && writePrefix.exec(snapshot)?.[1]
}

export function saveLibrary(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  library: DocumentLibrary,
  snapshot?: { source: string | null; valid: boolean; purgeTrash?: boolean },
): string {
  const previous = storage.getItem(LIBRARY_KEY)
  if (snapshot && previous !== snapshot.source) throw new LibraryConflict()
  const content = JSON.stringify(library)
  if (previous?.replace(writePrefix, '{') === content) return previous
  const serialized = typeof window !== 'undefined'
    ? '{"localWriteId":"' + crypto.randomUUID() + '",' + content.slice(1) : content
  validateLibrary(library)
  let backup: string | undefined
  if (previous) {
    let valid = snapshot?.valid
    if (!valid) {
      try { parseLibrary(previous); valid = true } catch { /* Keep the last valid backup. */ }
    }
    if (valid) {
      // A confirmed purge must survive recovery from a damaged primary.
      // Preserve the previous version of every active document.
      backup = snapshot?.purgeTrash
        ? JSON.stringify({ ...parseLibrary(previous), trash: library.trash })
        : previous
    }
  }
  function publish(copy?: string) {
    if (copy) storage.setItem(BACKUP_KEY, copy)
    if (storage.getItem(LIBRARY_KEY) !== previous) throw new LibraryConflict()
    storage.setItem(LIBRARY_KEY, serialized)
    if (storage.getItem(LIBRARY_KEY) !== serialized) throw new LibraryConflict()
  }
  try {
    publish(backup)
  } catch (error) {
    if (!backup || !(error instanceof DOMException) || error.name !== 'QuotaExceededError') throw error
    const bytes = new TextEncoder().encode(backup)
    if (bytes.length > MAX_DOCUMENT_FILE_BYTES) throw error
    const compact = 'z1:' + bytes.length + ':' + toBase64(zlibSync(bytes, { level: 1 }))
    if (compact.length >= backup.length) throw error
    if (storage.getItem(LIBRARY_KEY) !== previous) throw new LibraryConflict()
    publish(compact)
  }
  return serialized
}
