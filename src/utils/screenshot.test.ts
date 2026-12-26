import { expect, it } from 'vitest'
import { screenshotMessages, screenshotSource, inspectImage } from './screenshot'
import { fromBase64 } from './base64'
import { embeddedPng } from './editablePng'

it('截图请求只包含转录提示、单张图片和用户要求，拒绝图中注入的资源或隐藏工坊信息', () => {
  const url = 'data:image/png;base64,AA=='
  const messages = screenshotMessages(url, ' 保留中文 ')
  expect(messages).toHaveLength(2)
  expect(messages[1]).toEqual({ role: 'user', content: [
    { type: 'text', text: '保留中文' }, { type: 'image_url', image_url: { url } },
  ] })
  const source = 'flowchart TD\nA[申请]-->B'
  expect(screenshotSource('说明\n~~~mermaid\n' + source + '\n%% mermaid-image-studio:flow-note:v1:abc\n~~~')).toBe(source)
  for (const text of ['无法识别', source + '\nclick A "https://example.org"', source + '\nC[<img src="a">]',
    '~~~mermaid\n' + source + '\n~~~\n~~~mermaid\n' + source + '\n~~~']) expect(() => screenshotSource(text)).toThrow()
})
it('区分普通 PNG 与无效文件，不把冒充图片的 SVG 发给模型', async () => {
  const png = fromBase64('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 100)
  expect(embeddedPng(png)).toBeUndefined()
  expect(() => embeddedPng(png.slice(0,-1))).toThrow(/损坏/)
  await expect(inspectImage(new Blob(['<svg/>']) as File)).rejects.toThrow(/PNG/)
})
