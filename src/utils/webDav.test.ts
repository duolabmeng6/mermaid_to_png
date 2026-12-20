import { afterEach, describe, expect, it, vi } from 'vitest'
import * as fc from 'fast-check'
import {
  changeDav, writeSyncFile, DavDeleteConfirmation, DavRevisionConflict, DavUnavailableError, childName, cloudTitle, davConnection, listDav,
  readDav, readSyncFile, remoteName, strongTag, suggestCloudCopy, type DavEntry,
} from './webDav'
import { createWorkDocument, readSettings, serializeWorkDocument } from './workDocuments'
import { serializeLibraryFile } from './libraryFile'

const base = 'https://example.test/dav/%E5%9B%BE/'
const auth = { base, username: '测试用户', password: 'example:密码' }
const signal = new AbortController().signal
const entry: DavEntry = { name: remoteName('图 1', false), etag: '"a"', size: null, modified: null }
const doc = createWorkDocument({ settings: readSettings(), code: 'flowchart TD\nA --> B' }, '订单')
const source = serializeWorkDocument(doc)
const result = (body = source, tag = entry.etag) => new Response(body, { headers: { etag: tag } })
function mock() {
  const fn = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fn)
  return fn
}
afterEach(() => vi.unstubAllGlobals())

describe('WebDAV 地址和文档范围', () => {
  it('只允许 HTTPS 和回环地址，拒绝内嵌凭据、参数和路径歧义', () => {
    for (const address of ['http://127.0.0.1:8090', 'http://[::1]', 'http://localhost', 'https://example.test/dav']) {
      expect(davConnection({ ...auth, base: address }).base).toBe(address + '/')
    }
    for (const address of ['file:///dav', 'http://example.test', 'http://127.1.1.1.example.test',
      'https://a:b@example.test/', 'https://example.test/dav?key', base + '#token', base + 'a%2Ffile', 'https:host']) {
      expect(() => davConnection({ ...auth, base: address })).toThrow()
    }
    expect(() => davConnection({ ...auth, username: 'a:b' })).toThrow(/用户名/)
    expect(() => davConnection({ ...auth, username: '' })).toThrow(/用户名/)
  })
  it('支持文件夹内中文绝对或相对 href，拒绝跨站、遍历、二次编码、非工坊文件和双向控制符', () => {
    const name = encodeURIComponent(entry.name)
    for (const href of [name, base + name, '/dav/图/' + name]) expect(childName(base, href)).toBe(entry.name)
    for (const href of ['https://other.test/dav/图/', '//example.test/elsewhere/', '/dav/图2/', '../图/',
      'sub/', 'sub/../', '%2e%2e/图/', 'a%2f', 'a%252f', 'a%5c', '%00', '%E2%80%AE', 'bad%', 'https://u@example.test/dav/图/']) {
      expect(childName(base, href + name)).toBeUndefined()
    }
    for (const href of [name + '?x', name + '#y', 'foo.json', 'a.zip', 'file.html', name + '/']) {
      expect(childName(base, href)).toBeUndefined()
    }
  })
  it('任意合法上传名编码后只对应当前文件夹中的一份文件', () => {
    fc.assert(fc.property(fc.stringMatching(/^[a-zA-Z0-9_ .-]{1,64}$/), fc.boolean(), (value, all) => {
      fc.pre(!!value.trim())
      const name = remoteName(value, all)
      expect(childName(base, encodeURIComponent(name))).toBe(name)
    }))
    for (const invalid of ['', ' ', '目录/图', 'a?b', 'a%2fb', 'a'.repeat(81), '图'.repeat(80)]) {
      expect(() => remoteName(invalid, false)).toThrow()
    }
  })
  it('从本地标题生成合法的单文件名，保留副本编号和完整的 Unicode 字符', () => {
    expect(cloudTitle(' 退款/审核:完成? ')).toBe('退款-审核-完成-')
    expect(cloudTitle('  ')).toBe('未命名文档')
    expect(cloudTitle('图'.repeat(80), 2)).toMatch(/^图+ 2$/)
    const part = fc.constantFrom('🍊', '图', ' ', '#', '%2f', '\\', '/', ':', '"', '*', '\u202e', '\u0000', '\udc00', 'a')
    fc.assert(fc.property(fc.array(part, { maxLength: 120 }), fc.integer({ min: 1, max: 100 }), (parts, copy) => {
      const title = cloudTitle(parts.join(''), copy)
      if (copy > 1) expect(title.endsWith(' ' + copy)).toBe(true)
      const name = remoteName(title, false)
      expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255)
      expect(childName(base, encodeURIComponent(name))).toBe(name)
    }))
  })
  it('为同名文档建议新名称时跳过云端已有文件和本机关联的文件', () => {
    const entries = [{ ...entry, name: remoteName('RÉSUMÉ 2', false) }]
    const linked = (name: string) => name === remoteName('résumé 3', false)
    expect(suggestCloudCopy('résumé', entries, linked)).toBe('résumé 4')
  })
  it('只接受带双引号的强 ETag', () => {
    expect(strongTag('"v-1:22"')).toBe('"v-1:22"')
    for (const invalid of ['*', 'W/"w"', '"x", "y"', '"a"\n', 'v1', undefined]) expect(strongTag(invalid)).toBe('')
  })
})

describe('WebDAV 传输', () => {
  it('后台核对可复用强 ETag，304 不重新解析或上传，弱标记改为完整读取', async () => {
    const fetch = mock().mockResolvedValueOnce(new Response(null, { status: 304 })).mockResolvedValueOnce(result())
    await expect(readSyncFile(auth, entry.name, signal, entry.etag)).resolves.toBeUndefined()
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'GET', headers: { 'If-None-Match': entry.etag } })
    const file = await readSyncFile(auth, entry.name, signal, 'W/"a"')
    expect(file?.document.code).toBe(doc.code)
    expect(fetch.mock.calls[1][1]?.headers).not.toHaveProperty('If-None-Match')
    await expect(readSyncFile(auth, remoteName('整库', true), signal)).rejects.toThrow(/整库备份/)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('使用 UTF-8 Basic，仅在指定服务器请求头发送，禁止重定向和 Cookie', async () => {
    const fetch = mock().mockResolvedValueOnce(result())
    const file = await readDav(auth, entry, signal)
    expect(file.kind).toBe('document')
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe(base + encodeURIComponent(entry.name))
    expect(options).toMatchObject({
      method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
      headers: { Authorization: 'Basic ' + btoa(String.fromCharCode(...new TextEncoder().encode(auth.username + ':' + auth.password))) },
    })
    expect(options?.body).toBeUndefined()
    await expect(readDav(auth, { ...entry, name: '../' + entry.name }, signal)).rejects.toThrow(/文件名/)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('目录只取一层，匿名时不发认证头，拒绝外部实体和超长目录', async () => {
    const fetch = mock().mockResolvedValueOnce(new Response('<!DOCTYPE root>', { status: 207 }))
      .mockResolvedValueOnce(new Response('x', { status: 207, headers: { 'Content-Length': '999999999' } }))
      .mockResolvedValueOnce(new Response('图'.repeat(710000), { status: 207, headers: { 'Content-Length': '1' } }))
    await expect(listDav({ base, username: '', password: '' }, signal)).rejects.toThrow(/类型声明/)
    const options = fetch.mock.calls[0][1]
    expect(options).toMatchObject({ method: 'PROPFIND', headers: { Depth: '1' } })
    expect(options?.headers).not.toHaveProperty('Authorization')
    for (let i = 0; i < 2; i++) await expect(listDav(auth, signal)).rejects.toThrow(/过大/)
  })
  it('没有强版本时允许下载，禁止改删，错误格式和截断文件不会写入', async () => {
    const data = serializeLibraryFile({ version: 1, activeId: doc.id, documents: [doc] })
    const fetch = mock().mockResolvedValueOnce(result(data, 'W/"a"')).mockResolvedValueOnce(result(data))
      .mockResolvedValueOnce(result('{'))
    const file = await readDav(auth, { ...entry, name: remoteName('库', true), etag: '' }, signal)
    expect(file.kind).toBe('library')
    for (const text of [source, null]) await expect(changeDav(auth, file, text, signal)).rejects.toThrow(/强 ETag/)
    for (let i = 0; i < 2; i++) await expect(readDav(auth, entry, signal)).rejects.toThrow(/损坏/)
    expect(fetch).toHaveBeenCalledTimes(3)
  })
  it('重新核对内容和版本，服务端 ETag 重用也能阻止旧确认覆盖新内容', async () => {
    const fetch = mock().mockResolvedValueOnce(result()).mockResolvedValueOnce(result(source + ' '))
      .mockResolvedValueOnce(result(source, '"b"'))
    const file = await readDav(auth, entry, signal)
    for (const text of [source, null]) await expect(changeDav(auth, file, text, signal)).rejects.toThrow(/已变化/)
    expect(fetch.mock.calls.map(([, options]) => options?.method)).toEqual(['GET', 'GET', 'GET'])
  })
  it('有强版本才执行条件更新和删除，最终写入冲突原样报告', async () => {
    const fetch = mock().mockImplementation(async (_, options) =>
      options?.method === 'GET' ? result() : new Response(null, { status: options?.method === 'PUT' ? 204 : 412 }))
    const file = await readDav(auth, { ...entry, etag: '' }, signal)
    await changeDav(auth, file, source, signal)
    await expect(changeDav(auth, file, null, signal)).rejects.toThrow(/412.*已变化/)
    expect(fetch.mock.calls[2][1]).toMatchObject({ method: 'PUT', body: source, headers: { 'If-Match': '"a"' } })
    expect(fetch.mock.calls[4][1]).toMatchObject({ method: 'DELETE', body: undefined, headers: { 'If-Match': '"a"' } })
  })
  it('同一次同步使用刚读到的强版本，不重复读取或无条件重试', async () => {
    const fetch = mock().mockResolvedValueOnce(result()).mockResolvedValueOnce(new Response(null, { status: 412 }))
    const file = await readSyncFile(auth, entry.name, signal)
    await expect(writeSyncFile(auth, file, source, signal)).rejects.toThrow(/412/)
    expect(fetch.mock.calls.map(([, options]) => options?.method)).toEqual(['GET', 'PUT'])
    expect(fetch.mock.calls[1][1]?.headers).toMatchObject({ 'If-Match': file.entry.etag })
    file.entry.etag = ''
    await expect(writeSyncFile(auth, file, source, signal)).rejects.toThrow(/强 ETag/)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('区分服务器不支持条件删除与版本冲突，保留文件且不泄露响应正文', async () => {
    const fetch = mock().mockResolvedValueOnce(result()).mockResolvedValueOnce(result())
      .mockResolvedValueOnce(new Response('Conditional mutation not supported\n', { status: 412 }))
    const file = await readDav(auth, entry, signal)
    await expect(changeDav(auth, file, null, signal)).rejects.toThrow(/不支持.*删除.*文件已保留/)
    expect(fetch.mock.calls.map(([, options]) => options?.method)).toEqual(['GET', 'GET', 'DELETE'])
    expect(fetch.mock.calls[2][1]?.headers).toMatchObject({ 'If-Match': file.entry.etag })
  })
  it('仅针对明确不支持条件删除的文件单独确认，重新读取时内容和强版本都必须相同', async () => {
    const fetch = mock().mockResolvedValueOnce(result()).mockResolvedValueOnce(result())
      .mockResolvedValueOnce(new Response('Conditional mutation not supported', { status: 412 }))
    const file = await readDav(auth, entry, signal)
    const challenge = await changeDav(auth, file, null, signal).catch((e: unknown) => e)
    if (!(challenge instanceof DavDeleteConfirmation)) throw new Error('缺少删除确认')
    await expect(challenge.confirm(auth, file, 'other', signal)).rejects.toThrow(/核对/)
    await expect(challenge.confirm({ ...auth, base: base + 'else/' }, file, entry.name, signal)).rejects.toThrow(/核对/)
    await expect(challenge.confirm({ ...auth, username: 'other' }, file, entry.name, signal)).rejects.toThrow(/核对/)
    expect(fetch).toHaveBeenCalledTimes(3)
    for (const response of [result(source + ' '), result(source, '"other"'), result(source, 'W/"a"')]) {
      fetch.mockResolvedValueOnce(response)
      await expect(challenge.confirm(auth, file, entry.name, signal)).rejects.toBeInstanceOf(DavRevisionConflict)
    }
    expect(fetch.mock.calls.filter(([, options]) => options?.method === 'DELETE')).toHaveLength(1)
    fetch.mockResolvedValueOnce(result()).mockResolvedValueOnce(new Response(null, { status: 204 }))
    await challenge.confirm(auth, file, entry.name, signal)
    expect(fetch.mock.calls.at(-1)?.[1]?.method).toBe('DELETE')
    expect(fetch.mock.calls.at(-1)?.[1]?.headers).not.toHaveProperty('If-Match')
  })
  it('区分网络临时不可用和需要用户处理的拒绝、配置错误或版本冲突', async () => {
    const fetch = mock()
    for (const status of [408, 425, 429, 500, 502, 503, 504, 520, 522, 524]) {
      fetch.mockResolvedValueOnce(new Response('server error', { status }))
      await expect(listDav(auth, signal)).rejects.toBeInstanceOf(DavUnavailableError)
    }
    for (const status of [400, 401, 403, 404, 405, 409, 412, 413, 423, 501, 507]) {
      fetch.mockResolvedValueOnce(new Response('permission or configuration error', { status }))
      await expect(listDav(auth, signal)).rejects.not.toBeInstanceOf(DavUnavailableError)
    }
    fetch.mockRejectedValueOnce(new TypeError('offline'))
    await expect(listDav(auth, signal)).rejects.toBeInstanceOf(DavUnavailableError)
    fetch.mockRejectedValueOnce(new DOMException('Stopped', 'AbortError'))
    await expect(listDav(auth, signal)).rejects.not.toBeInstanceOf(DavUnavailableError)
  })
  it('不把响应中的无效 UTF-8 当作断网并反复重试', async () => {
    const fetch = mock()
    for (const bytes of [[0xff], [0xe4, 0xb8]]) {
      fetch.mockResolvedValueOnce(new Response(new Uint8Array(bytes), { status: 207 }))
      const reading = listDav(auth, signal)
      await expect(reading).rejects.toThrow(/UTF-8/)
      await expect(reading).rejects.not.toBeInstanceOf(DavUnavailableError)
    }
  })
  it('请求超时允许重连，用户同时取消时优先停止', async () => {
    const timeout = AbortSignal.abort(new DOMException('Timeout', 'TimeoutError'))
    const clock = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout)
    try {
      mock().mockRejectedValue(timeout.reason)
      await expect(listDav(auth, signal)).rejects.toBeInstanceOf(DavUnavailableError)
      const cancelled = AbortSignal.abort()
      await expect(listDav(auth, cancelled)).rejects.toBe(cancelled.reason)
    } finally { clock.mockRestore() }
  })
  it('遵守 Retry-After 秒数和 HTTP 日期，忽略无效或过期值', async () => {
    const fetch = mock()
    const now = Date.parse('2026-01-06T10:00:00Z')
    const time = vi.spyOn(Date, 'now').mockReturnValue(now)
    try {
      for (const [header, ms] of [
        ['90', 90_000], ['Tue, 06 Jan 2026 10:00:40 GMT', 40_000],
        ['Tue, 06 Jan 2026 09:00:00 GMT', 0], ['invalid', 0],
      ] as const) {
        fetch.mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': header } }))
        await expect(listDav(auth, signal)).rejects.toMatchObject({ retryAfter: ms })
      }
    } finally { time.mockRestore() }
  })
  it('错误只展示安全提示，取消后不继续处理响应', async () => {
    const fetch = mock()
    for (const status of [401, 403, 404, 405, 409, 413, 423, 507]) {
      fetch.mockResolvedValueOnce(new Response('sensitive server response', { status }))
      const request = readDav(auth, entry, signal)
      await expect(request).rejects.toThrow('HTTP ' + status)
      await expect(request).rejects.not.toThrow('sensitive')
    }
    fetch.mockRejectedValueOnce(new TypeError('secret'))
    await expect(readDav(auth, entry, signal)).rejects.toThrow(/CORS/)
    const abort = new AbortController()
    fetch.mockResolvedValueOnce(result())
    const reading = readDav(auth, entry, abort.signal)
    abort.abort()
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' })
  })
})
