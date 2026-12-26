import { fromBase64, toBase64 } from './base64'
import { decodeImageDocument, MAX_PAYLOAD, metadataId } from './editableImage'
import { MAX_DOCUMENT_FILE_BYTES } from './workDocuments'

const signature = [137,80,78,71,13,10,26,10]
const keyword = new TextEncoder().encode(metadataId + '\0')
// Compression flag, method, empty language tag and empty translated keyword.
const headerSize = keyword.length + 4
const table = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value
})
function crc(bytes: Uint8Array) {
  let value = 0xffffffff
  for (const byte of bytes) value = (value >>> 8) ^ table[(value ^ byte) & 255]
  return (value ^ 0xffffffff) >>> 0
}

function scan(bytes: Uint8Array) {
  const invalid = new Error('PNG 文件损坏或源码块无效，请重新导出。')
  if (bytes.length > MAX_DOCUMENT_FILE_BYTES || signature.some((v,i) => bytes[i] !== v)) throw invalid
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let payload: Uint8Array | undefined
  let pixels = false
  for (let pos = 8; pos + 12 <= bytes.length;) {
    const length = view.getUint32(pos)
    const end = pos + 8 + length
    if (end + 4 > bytes.length || crc(bytes.subarray(pos + 4, end)) !== view.getUint32(end)) throw invalid
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8))
    if ((pos === 8) !== (type === 'IHDR') || (type === 'IHDR' && length !== 13)) throw invalid
    if (type === 'IDAT' && length) pixels = true
    if (type === 'IEND') {
      if (!pixels || length || end + 4 !== bytes.length) throw invalid
      return { pos, payload }
    }
    if (type === 'iTXt') {
      const data = bytes.subarray(pos + 8, end)
      if (keyword.every((v,i) => data[i] === v)) {
        if (payload || length <= headerSize || length > headerSize + MAX_PAYLOAD ||
            data.subarray(keyword.length, headerSize).some(Boolean)) throw invalid
        payload = data.subarray(headerSize)
      }
    }
    pos = end + 4
  }
  throw invalid
}

export function embeddedPng(bytes: Uint8Array) {
  const { payload } = scan(bytes)
  return payload ? decodeImageDocument(toBase64(payload)) : undefined
}

export function importPng(bytes: Uint8Array) {
  const doc = embeddedPng(bytes)
  if (!doc) throw new Error('PNG 未包含工坊源码包。请从原稿导出时勾选「包含可编辑源码」，再下载并导入原文件。')
  return doc
}

export function embedPng(bytes: Uint8Array, data: string) {
  const { pos, payload } = scan(bytes)
  if (payload) throw new Error('PNG 已包含源码包。')
  const json = fromBase64(data, MAX_PAYLOAD)
  const length = headerSize + json.length
  if (bytes.length + length + 12 > MAX_DOCUMENT_FILE_BYTES) throw new Error('可编辑 PNG 超过 31 MiB，请降低清晰度。')
  const out = new Uint8Array(bytes.length + length + 12)
  const view = new DataView(out.buffer)
  out.set(bytes.subarray(0, pos))
  view.setUint32(pos, length)
  out.set([105,84,88,116], pos + 4)
  out.set(keyword, pos + 8)
  out.set(json, pos + 8 + headerSize)
  view.setUint32(pos + 8 + length, crc(out.subarray(pos + 4, pos + 8 + length)))
  out.set(bytes.subarray(pos), pos + 12 + length)
  return out
}
