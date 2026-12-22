import { fromBase64, toBase64 } from './base64'
import { sharingOptions } from './documentSharing'
import { createWorkDocument, importWorkDocument, serializeWorkDocument, type DocumentSettings } from './workDocuments'
import { scanMermaid } from './extractMermaidBlocks'

export const MAX_PAYLOAD = 1024 * 1024
export const metadataId = 'mermaid-image-studio-document'

export function encodeImageDocument(source: string, title: string, settings: DocumentSettings) {
  const clean = sharingOptions(source)
  if (clean?.code === null) throw new Error('无法安全移除工坊备注或资料链接，请取消包含源码。')
  const code = clean?.code ?? source
  const data = serializeWorkDocument(createWorkDocument({ code, settings }, title))
  const bytes = new TextEncoder().encode(data)
  if (bytes.length > MAX_PAYLOAD) throw new Error('可编辑源码包超过 1 MiB，请单独导出文档。')
  return toBase64(bytes)
}

export function decodeImageDocument(data: string) {
  try {
    const bytes = fromBase64(data, MAX_PAYLOAD)
    if (toBase64(bytes) !== data) throw new Error()
    const doc = importWorkDocument(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    const { blocks, open } = scanMermaid(doc.code)
    if (open || blocks.length !== 1 || blocks[0].code.trim() !== doc.code.trim() || !doc.code.trim()) throw new Error()
    return doc
  } catch {
    throw new Error('图片源码包已损坏、超过限制或版本不受支持。')
  }
}

// Only inspect detached XML. Never mount, preview or fetch the supplied SVG.
export function svgPayload(source: string) {
  if (/<!\s*(?:DOCTYPE|ENTITY)|<\?(?!xml\s)/i.test(source)) throw new Error('为安全起见，拒绝包含外部声明的 SVG。')
  const xml = new DOMParser().parseFromString(source, 'application/xml')
  const root = xml.documentElement
  const entries = xml.querySelectorAll('[id="' + metadataId + '"]')
  const item = entries[0]
  if (root.localName !== 'svg' || root.namespaceURI !== 'http://www.w3.org/2000/svg' ||
      xml.querySelector('parsererror') || entries.length !== 1 || item.parentNode !== root ||
      item.localName !== 'metadata' || item.namespaceURI !== root.namespaceURI ||
      item.childNodes.length !== 1 || item.firstChild?.nodeType !== 3) {
    throw new Error('找不到唯一的工坊源码包，请使用包含可编辑源码的 SVG。')
  }
  return item.textContent ?? ''
}
