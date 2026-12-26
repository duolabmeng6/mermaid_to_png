import { expect, it } from 'vitest'
import { shareHtml } from './shareHtml'
import { encodeImageDocument } from './editableImage'
import { readDocumentFile } from './documentImport'
import { readSettings } from './workDocuments'
import type { OfficeDiagram } from './officeDiagram'

const injection = '</script><img src=x onerror="alert(1)"> $&'
const sample: OfficeDiagram = {
  width: 500, height: 400, svg: '<svg/>', kind: 'flow', starts: [0], edges: [],
  nodes: [{ x: 0, y: 0, width: 30, height: 20, label: injection, annotation: { url: 'https://hidden.invalid', note: '保密说明' } }],
}
it('脚本、用户文字和可编辑数据隔离，备注需明确勾选，站内预览禁止脚本', () => {
  const normal = shareHtml(sample, injection, false)
  expect(normal).not.toMatch(/<img src=x|保密说明|hidden\.invalid|<meta name="mermaid-studio-document"/)
  expect(normal.match(/<script nonce=/g)).toHaveLength(1)
  const data = JSON.parse(normal.match(/id="diagram">(.+?)<\/script>/)![1])
  expect(data.title).toBe(injection)
  expect(data.nodes[0].label).toBe(injection)
  const next = shareHtml(sample, '分享', true, '', true)
  expect(next).toContain('保密说明')
  expect(next).not.toMatch(/hidden\.invalid|<script nonce=/)
  expect(() => readDocumentFile('只读.html', normal)).toThrow(/源码包/)
})
it('可编辑 HTML 只读取一个经过验证的工坊数据包，不解析或打开用户 HTML', () => {
  const code = 'flowchart TD\n A[中文] --> B'
  const payload = encodeImageDocument(code, '文档', readSettings())
  const page = shareHtml(sample, '文档', false, payload)
  expect(readDocumentFile('分享.HTML', '<script>throw 42</script>' + page).code).toBe(code)
  expect(() => readDocumentFile('分享.html', page + page)).toThrow(/唯一/)
  expect(() => shareHtml(sample, '名称', true, 'abc">')).toThrow()
})
