import { expect, it } from 'vitest'
import { encodeImageDocument, decodeImageDocument, svgPayload, MAX_PAYLOAD } from './editableImage'
import { readSettings } from './workDocuments'
import { encodeCommentData } from './nodeAnnotation'
import { fromBase64, toBase64 } from './base64'

const settings = { ...readSettings(), apiKey: 'not-for-export' }
const source = 'flowchart LR\n A[你好🌲] --> B\n %% 手写'
it('图片仅带图表、标题和允许的出图参数，工坊资料移除', () => {
  const note = encodeCommentData({nodeId:'A',note:'内部',url:'https://example.org/'})
  const data = encodeImageDocument(source + '\n%% mermaid-image-studio:flow-note:v1 ' + note, '图表', settings)
  const json = new TextDecoder().decode(fromBase64(data, MAX_PAYLOAD))
  expect(json).not.toMatch(/内部|https:|apiKey|flow-note|updatedAt|"id"/)
  expect(decodeImageDocument(data).code.trim()).toBe(source)
  expect(decodeImageDocument(data).id).not.toBe(decodeImageDocument(data).id)
})
it('可编辑图片保留已选排版引擎', () => {
  const options = readSettings()
  options.nodeSizing.engine = 'elk'
  const restored = decodeImageDocument(encodeImageDocument(source, '图表', options))
  expect(restored.settings.nodeSizing.engine).toBe('elk')
  expect(restored.code.trim()).toBe(source)
})
it('拒绝无法清理、损坏、超限和未知版本', () => {
  expect(() => encodeImageDocument(source+'\n%% mermaid-image-studio:fold:v1 ???','图表',settings)).toThrow()
  expect(() => encodeImageDocument('x'.repeat(MAX_PAYLOAD), '图表', settings)).toThrow()
  expect(() => decodeImageDocument('!!!!')).toThrow()
  expect(() => decodeImageDocument(toBase64(new TextEncoder().encode('{"version":999}')))).toThrow()
  expect(() => svgPayload('<!DOCTYPE svg><svg/>')).toThrow(/安全/)
})
