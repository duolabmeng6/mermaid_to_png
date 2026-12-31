import { entries, mergeWorkflow, readWorkflow } from './libraryWorkflow'
import {
  settingsKey, validateLibrary, type DocumentLibrary, type WorkDocument,
} from './workDocuments'

export const LIBRARY_EXTENSION = '.mermaid-library.json'
export const DOCUMENT_EXTENSION = '.mermaid-studio.json'
export const MAX_LIBRARY_BYTES = 64 * 1024 * 1024
const format = 'mermaid-image-studio-library'
export type ImportMode = 'merge' | 'replace'
export type LibraryFile = { library: DocumentLibrary; exportedAt: string }

// Export only validated document fields. In particular, never copy all of localStorage.
export function serializeLibraryFile(library: DocumentLibrary, includeTrash = false, includeWorkflow = false, includeDrafts = false) {
  const snapshot = validateLibrary(library)
  if (!includeTrash) delete snapshot.trash
  if (includeWorkflow || includeDrafts) readWorkflow(library, snapshot, includeWorkflow, includeDrafts)
  const source = JSON.stringify({ format, ...(includeWorkflow && { workflows: 1 }), ...(includeDrafts && { sopDrafts: 1 }), exportedAt: new Date().toISOString(), ...snapshot })
  if (new Blob([source]).size > MAX_LIBRARY_BYTES) throw new Error('文档库超过 64 MiB，请分开导出。')
  return source
}

export function parseLibraryFile(source: string): LibraryFile {
  const value = JSON.parse(source.replace(/^\uFEFF/, ''))
  if (value?.format === 'mermaid-image-studio-document') throw new Error('这是单份文档，请使用「导入单份文档」。')
  if (value?.format !== format || value.version !== 1 || typeof value.exportedAt !== 'string' ||
      !Number.isFinite(Date.parse(value.exportedAt))) {
    throw new Error('文件格式或版本不匹配，请选择「导出全部文档」生成的 JSON 文件。')
  }
  try {
    const library = validateLibrary(value)
    if (value.workflows === 1 || value.sopDrafts === 1) readWorkflow(value, library, value.workflows === 1, value.sopDrafts === 1)
    return { exportedAt: value.exportedAt, library }
  }
  catch { throw new Error('文件中的文档、排版设置或编号无效，未导入任何内容。') }
}

// Match each existing document at most once so intentional duplicate documents
// survive a round trip, but importing the same archive twice is idempotent.
function missing(local: WorkDocument[], incoming: WorkDocument[], ids: Map<string,string>) {
  const buckets = new Map<string, string[]>()
  // The JSON array ends the header unambiguously, even with quotes or newlines.
  // Keep the (possibly multi-MiB) body intact instead of escaping it into JSON.
  const key = (doc: WorkDocument) => settingsKey(doc.settings, doc.title) + doc.code
  for (let i = local.length - 1; i >= 0; i--) {
    const k = key(local[i])
    const group = buckets.get(k) ?? []
    group.push(local[i].id)
    buckets.set(k, group)
  }
  return incoming.filter(doc => {
    const existing = buckets.get(key(doc))?.pop()
    if (existing) ids.set(doc.id, existing)
    return !existing
  })
}

export function planLibraryImport(local: DocumentLibrary, incoming: DocumentLibrary, mode: ImportMode) {
  const ids = new Map<string, string>()
  const documents = mode === 'merge' ? missing(local.documents, incoming.documents, ids) : incoming.documents
  const trash = missing(local.trash ?? [], incoming.trash ?? [], ids)
  return { documents, trash, skipped: incoming.documents.length - documents.length, ids }
}

export function importLibrary(local: DocumentLibrary, incoming: DocumentLibrary, mode: ImportMode): DocumentLibrary {
  const plan = planLibraryImport(local, incoming, mode)
  // Allocate both ends before copying links. Also map documents skipped as
  // duplicates, without reusing a foreign ID, undo history or AI conversation.
  const { ids } = plan
  const copy = ({ links, scenarios, sopDrafts, ...doc }: WorkDocument) => {
    const id = crypto.randomUUID()
    ids.set(doc.id, id)
    return { ...doc, id }
  }
  const added = plan.documents.map(copy)
  const trash = [...local.trash ?? [], ...plan.trash.map(copy)]
  const documents = mode === 'merge' ? [...local.documents, ...added] : added
  const sources = new Map(entries(incoming).map(doc => [ids.get(doc.id), doc]))
  let changed = !!(added.length || plan.trash.length)
  const restore = (doc: WorkDocument) => {
    const source = sources.get(doc.id)
    if (!source) return doc
    const restored = mergeWorkflow(doc, source, ids)
    if (restored !== doc) changed = true
    return restored
  }
  const activeId = mode === 'merge' && local.documents.length ? local.activeId : ids.get(incoming.activeId)!
  const next = { version: 1 as const, activeId, documents: documents.map(restore), trash: trash.map(restore) }
  return changed ? next : local
}

export function libraryFileName() {
  const date = new Date()
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString()
  return 'Mermaid 文档库 ' + local.slice(0, 19).replace('T', ' ').replaceAll(':', '-')
}
