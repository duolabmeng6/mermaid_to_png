import { expect, it } from 'vitest'
import * as fc from 'fast-check'
import { copyTitle, matchingDocument, readDocumentFile } from './documentImport'
import { MAX_SOURCE_LENGTH, readSettings, serializeWorkDocument } from './workDocuments'

it('按文件名导入 Markdown 和 Mermaid，保留文本，设置与当前文档无关', () => {
  fc.assert(fc.property(fc.constantFrom('.MMD', '.Mermaid', '.markdown', '.md'), fc.string(),
    (extension, tail) => {
      const code = '# 流程\r\n~~~mermaid\ngraph LR\nA --> B\n~~~\r' + tail.replaceAll('\0', ' ')
      expect(readDocumentFile('人事.入职' + extension, code)).toMatchObject({
        title: '人事.入职', code, settings: readSettings(),
      })
    }))
})

it('无效 JSON 不当源码导入，拒绝空白、二进制和超长文本', () => {
  expect(() => readDocumentFile('file.json', 'graph LR')).toThrow()
  expect(() => readDocumentFile('file.md', ' \r\n')).toThrow(/内容/)
  expect(() => readDocumentFile('file.mmd', 'a\0b')).toThrow(/UTF-8/)
  expect(() => readDocumentFile('file.mmd', 'a'.repeat(MAX_SOURCE_LENGTH + 1))).toThrow(/上限/)
})

it('相同源码与设置优先匹配同名文档，标题、同步身份和修改时间不决定内容是否相同', () => {
  const doc = readDocumentFile('申请.mmd', 'graph TD\nA-->B')
  const same = readDocumentFile('file.json', serializeWorkDocument(doc))
  const other = { ...doc, title: '旧名字', pendingUpload: 'x'.repeat(64) }
  const copy = { ...doc, title: '申请 副本' }
  expect(matchingDocument([other, doc], same)).toBe(doc)
  expect(matchingDocument([other], same)).toBe(other)
  expect(copyTitle([doc, copy], same)).toBe('申请 副本 2')
  expect(matchingDocument([doc], { ...same, settings: readSettings({ theme: 'forest' }) })).toBeUndefined()
  expect(matchingDocument([doc], { ...same, code: 'graph LR' })).toBeUndefined()
})

it('只导入源码时可打开不同主题、不同换行格式的原件，JSON 仍完整比较', () => {
  const text = 'flowchart LR\n  A[登记] --> B[审批]'
  const styled = { ...readDocumentFile('已有文档.mmd', text), settings: readSettings({ theme: 'forest' }) }
  const raw = readDocumentFile('工号.mmd', text.replaceAll('\n', '\r\n'))
  expect(matchingDocument([styled], raw, true)).toBe(styled)
  expect(matchingDocument([styled], raw)).toBeUndefined()
  expect(matchingDocument([styled], { ...raw, code: text + ' ' }, true)).toBeUndefined()
  expect(matchingDocument([styled], { ...raw, code: text })).toBeUndefined()
  expect(styled.code).toBe(text)
  expect(raw.code).toContain('\r\n')
})
