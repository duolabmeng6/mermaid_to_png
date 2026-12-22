import { expect, it } from 'vitest'
import { fromBase64 } from './base64'
import { encodeImageDocument } from './editableImage'
import { embedPng, importPng } from './editablePng'
import { readSettings } from './workDocuments'

const png = fromBase64('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 100)
const code = 'flowchart LR\n A[周末🌳] --> B'
const payload = encodeImageDocument(code, '你好', readSettings())
it('UTF-8 iTXt 往返，原始像素块不变', () => {
  const out = embedPng(png, payload)
  expect(new TextDecoder().decode(out)).toContain('周末🌳')
  expect(importPng(out).code).toBe(code)
  expect(out.slice(0, png.length - 12)).toEqual(png.slice(0, -12))
  expect(out.slice(-12)).toEqual(png.slice(-12))
  expect(() => embedPng(out, payload)).toThrow()
})
it('拒绝普通图、截断、长度溢出、签名错误、CRC 错误、重复和尾随数据', () => {
  const data = embedPng(png, payload)
  const chunk = data.slice(png.length - 12, -12)
  for (const bad of [png, data.slice(1), data.slice(0,-1), data.slice(0,-12), data.slice().fill(255,8,12),
    data.slice().fill(0,-20,-16), new Uint8Array([...data.slice(0,-12), ...chunk, ...data.slice(-12)]),
    new Uint8Array([...data,0])]) expect(() => importPng(bad)).toThrow()
})

it('拒绝 CRC 正确但编码不是 UTF-8 的源码', () => {
  expect(() => importPng(embedPng(png, '/w=='))).toThrow(/源码包/)
})
