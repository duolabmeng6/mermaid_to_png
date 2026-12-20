import {
  availableTitle, createWorkDocument, importWorkDocument, MAX_SOURCE_LENGTH, readSettings, type WorkDocument,
} from './workDocuments'

export const documentTypes = '.json,application/json,.mmd,.mermaid,.md,.markdown'
const textExtension = /\.(?:md|markdown|mmd|mermaid)$/i

export function readDocumentFile(name: string, source: string) {
  if (!textExtension.test(name)) return importWorkDocument(source)
  if (source.length > MAX_SOURCE_LENGTH) throw new Error('源码超过文档大小上限，请拆分后导入。')
  if (!source.trim()) throw new Error('文件里没有内容，请选择包含源码的文件。')
  if (source.includes('\0')) throw new Error('请将源码保存为 UTF-8 文本后再导入。')
  return createWorkDocument({ code: source, settings: readSettings() }, name.replace(textExtension, ''))
}

export function sameDocumentContent(a: WorkDocument, b: WorkDocument) {
  return a.code === b.code && JSON.stringify(a.settings) === JSON.stringify(b.settings)
}

export function matchingDocument(local: WorkDocument[], incoming: WorkDocument) {
  // Prefer the document of the same name, including when the user has made copies.
  const same = (doc: WorkDocument) => sameDocumentContent(doc, incoming)
  return local.find(doc => doc.title === incoming.title && same(doc)) ?? local.find(same)
}

export function copyTitle(local: WorkDocument[], incoming: WorkDocument) {
  return availableTitle(local, incoming.title.replace(/ 副本(?: \d+)?$/, ''), ' 副本')
}
