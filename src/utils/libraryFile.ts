import {
  MAX_DOCUMENTS, validateLibrary, type DocumentLibrary, type WorkDocument,
} from './workDocuments'

export const LIBRARY_EXTENSION = '.mermaid-library.json'
export const DOCUMENT_EXTENSION = '.mermaid-studio.json'
export const MAX_LIBRARY_BYTES = 64 * 1024 * 1024
const format = 'mermaid-image-studio-library'
export type ImportMode = 'merge' | 'replace'
export type LibraryFile = { library: DocumentLibrary; exportedAt: string }

// Export only validated document fields. In particular, never copy all of localStorage.
export function serializeLibraryFile(library: DocumentLibrary, includeTrash = false) {
  const snapshot = validateLibrary(library)
  if (!includeTrash) delete snapshot.trash
  const source = JSON.stringify({ format, exportedAt: new Date().toISOString(), ...snapshot })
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
  try { return { exportedAt: value.exportedAt, library: validateLibrary(value) } }
  catch { throw new Error('文件中的文档、排版设置或编号无效，未导入任何内容。') }
}

// Match each existing document at most once so intentional duplicate documents
// survive a round trip, but importing the same archive twice is idempotent.
function missing(local: WorkDocument[], incoming: WorkDocument[]) {
  const pool = local.slice()
  return incoming.filter(doc => {
    const i = pool.findIndex(item => item.title === doc.title && item.code === doc.code &&
      JSON.stringify(item.settings) === JSON.stringify(doc.settings))
    if (i === -1) return true
    pool.splice(i, 1)
    return false
  })
}

export function planLibraryImport(local: DocumentLibrary, incoming: DocumentLibrary, mode: ImportMode) {
  const documents = mode === 'merge' ? missing(local.documents, incoming.documents) : incoming.documents
  const trash = missing(local.trash ?? [], incoming.trash ?? [])
  const total = documents.length + (mode === 'merge' ? local.documents.length : 0)
  const trashTotal = trash.length + (local.trash?.length ?? 0)
  const problem = total > MAX_DOCUMENTS ? `合并后有 ${total} 份文档，超过 ${MAX_DOCUMENTS} 份上限。请先腾出空间或选择替换。`
    : trashTotal > MAX_DOCUMENTS ? `合并后回收站有 ${trashTotal} 份文档，超过 ${MAX_DOCUMENTS} 份上限。请先腾出空间。` : ''
  return { documents, trash, skipped: incoming.documents.length - documents.length, problem }
}

export function importLibrary(local: DocumentLibrary, incoming: DocumentLibrary, mode: ImportMode): DocumentLibrary {
  const plan = planLibraryImport(local, incoming, mode)
  if (plan.problem) throw new Error(plan.problem)
  if (!plan.documents.length && !plan.trash.length) return local
  // Importing an old version must not reuse the editor's undo stack or an AI conversation.
  const copy = (document: WorkDocument) => ({ ...document, id: crypto.randomUUID() })
  const added = plan.documents.map(copy)
  const documents = mode === 'merge' ? [...local.documents, ...added] : added
  const activeId = mode === 'merge' ? local.activeId
    : added[incoming.documents.findIndex(doc => doc.id === incoming.activeId)].id
  return { version: 1, activeId, documents, trash: [...(local.trash ?? []), ...plan.trash.map(copy)] }
}

export function libraryFileName() {
  const date = new Date()
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString()
  return 'Mermaid 文档库 ' + local.slice(0, 19).replace('T', ' ').replaceAll(':', '-')
}
