import { svgPayload, decodeImageDocument } from './editableImage'
import {
  availableTitle, createWorkDocument, importWorkDocument, MAX_SOURCE_LENGTH, readSettings, settingsKey, type DocumentContent, type WorkDocument,
} from './workDocuments'

export const documentTypes = '.json,application/json,.mmd,.mermaid,.md,.markdown,.svg,.png,.jpg,.jpeg,.webp,.csv,.tsv,.xlsx,.html'
const textExtension = /\.(?:md|markdown|mmd|mermaid)$/i
export const isSourceFile = (name: string) => textExtension.test(name)

export function readDocumentFile(name: string, source: string) {
  if (/\.html$/i.test(name)) {
    // Read one known inert field. Never parse or execute an imported web page.
    const matches = source.matchAll(/<meta name="mermaid-studio-document" content="([A-Za-z0-9+/]+=*)">/g)
    const data = matches.next().value?.[1]
    if (!data || !matches.next().done) throw new Error('找不到唯一的工坊源码包，请在分享时勾选「包含可编辑源码」。')
    return decodeImageDocument(data)
  }
  if (/\.svg$/i.test(name)) return decodeImageDocument(svgPayload(source))
  if (!isSourceFile(name)) return importWorkDocument(source)
  if (source.length > MAX_SOURCE_LENGTH) throw new Error('源码超过文档大小上限，请拆分后导入。')
  if (!source.trim()) throw new Error('文件里没有内容，请选择包含源码的文件。')
  if (source.includes('\0')) throw new Error('请将源码保存为 UTF-8 文本后再导入。')
  return createWorkDocument({ code: source, settings: readSettings() }, name.replace(textExtension, ''))
}

// Source files don't carry theme, layout or PNG preferences. Treat platform
// line endings as equivalent without ever normalizing either stored document.
function sourceKey(code: string) {
  return code.includes('\r') ? code.replace(/\r\n?/g, '\n') : code
}

export function sameDocumentContent(a: DocumentContent, b: DocumentContent, sourceOnly = false) {
  if (sourceOnly) return sourceKey(a.code) === sourceKey(b.code)
  return a.code === b.code && settingsKey(a.settings) === settingsKey(b.settings)
}

export function matchingDocument(local: WorkDocument[], incoming: WorkDocument, sourceOnly = false) {
  const code = sourceOnly ? sourceKey(incoming.code) : incoming.code
  let other: WorkDocument | undefined
  for (const doc of local) {
    if (sourceOnly ? sourceKey(doc.code) !== code : !sameDocumentContent(doc, incoming)) continue
    if (doc.title === incoming.title) return doc
    other ??= doc
  }
  return other
}

export function copyTitle(local: WorkDocument[], incoming: WorkDocument) {
  return availableTitle(local, incoming.title.replace(/ 副本(?: \d+)?$/, ''), ' 副本')
}
