import { toBase64 } from './base64'
import { fingerprint } from './davSyncState'
import { DOCUMENT_EXTENSION, LIBRARY_EXTENSION, MAX_LIBRARY_BYTES, parseLibraryFile, type LibraryFile } from './libraryFile'
import { companion, joinDocument, MARKDOWN_EXTENSION, readCompanion, splitDocument } from './davMarkdown'
import { documentTitle, MAX_DOCUMENT_FILE_BYTES, type WorkDocument } from './workDocuments'

export interface DavConnection { base: string; username: string; password: string }
export interface DavSession extends DavConnection { account: string }
export interface DavEntry { name: string; size: number | null; modified: number | null; etag: string }
export type DavFile = { entry: DavEntry; source: string } &
  ({ kind: 'library'; file: LibraryFile } | { kind: 'document'; document: WorkDocument; config: string })

const directoryBody = '<?xml version="1.0" encoding="utf-8"?>' +
  '<D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/><D:getlastmodified/><D:getcontentlength/><D:getetag/></D:prop></D:propfind>'
const changed = '远端文件已变化，请刷新列表并重新查看后再操作。'
export class DavRevisionConflict extends Error {
  constructor(message: string, readonly listing?: DavEntry[]) { super(message) }
}
export class DavAuthenticationError extends Error {}
export class DavUnavailableError extends Error {
  constructor(message: string, readonly retryAfter = 0) { super(message) }
}

function retryAfterMs(value: string | null) {
  if (!value) return 0
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now()
  return Number.isFinite(delay) ? Math.max(0, Math.min(delay, 86_400_000)) : 0
}

class ConditionalDeleteUnsupported extends Error {}
export class DavDeleteConfirmation extends Error {
  constructor(private readonly base: string, private readonly username: string, readonly name: string, private readonly tag: string) {
    super('服务器不支持带版本校验的删除，远端文件已保留。')
  }

  async confirm(connection: DavConnection, file: DavFile, typedName: string, signal: AbortSignal) {
    const { base, username } = davConnection(connection)
    if (typedName !== this.name || file.entry.name !== this.name || base !== this.base || username !== this.username ||
        !this.tag || file.entry.etag !== this.tag) throw new Error('请核对要删除的远端文件。')
    await checkCurrent(connection, file, signal)
    await removeFile(connection, file, signal, true)
  }
}

const maxListingBytes = 2 * 1024 * 1024
// A separate resource. Never accept this path from a document name or a DAV href.
export const DAV_SETTINGS_FILE = 'mermaid-studio.settings.json'
const settingsTarget = Symbol('settings')
const maxSettingsBytes = 96 * 1024
class MissingSettings extends Error {}

// The same normalized account + directory identifies a destination while offline.
export function davAccount({ base, username }: Pick<DavConnection, 'base' | 'username'>) {
  return fingerprint(JSON.stringify([base, username]))
}

export async function davSession(input: DavConnection): Promise<DavSession> {
  const connection = davConnection(input)
  // Do not persist the URL or username in a link when "remember" is off.
  const account = await davAccount(connection)
  return { ...connection, account }
}

export function davConnection(input: DavConnection): DavConnection {
  const value = input.base.trim()
  let url: URL
  try { url = new URL(value) } catch { throw new Error('请输入完整的 WebDAV 文件夹地址。') }
  const local = ['localhost', '[::1]'].includes(url.hostname) || /^127\.\d+\.\d+\.\d+$/.test(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('请使用 HTTPS 地址。只有本机服务可以使用 HTTP。')
  }
  if (!/^https?:\/\/[^/]/i.test(value) || url.username || url.password || /[?#\\\u0000-\u001f]|%(?:2f|5c)/i.test(value)) {
    throw new Error('请使用不带账号、查询参数或片段的文件夹地址。')
  }
  const username = input.username.trim()
  if (/[:\u0000-\u001f]/.test(username) || (!username && input.password)) throw new Error('请检查 WebDAV 用户名。')
  url.pathname = url.pathname.replace(/\/+$/, '') + '/'
  return { base: url.href, username, password: input.password }
}

export const isLibraryName = (name: string) => name.endsWith(LIBRARY_EXTENSION)

export function displayName(file: DavEntry) {
  return file.name.slice(0, -(isLibraryName(file.name) ? LIBRARY_EXTENSION : MARKDOWN_EXTENSION).length)
}

function checkName(name: string, internal = false) {
  if (!name || /[\\/\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]|%(?:2e|2f|5c|25)/i.test(name) ||
    !((name.endsWith(MARKDOWN_EXTENSION) && name.length > MARKDOWN_EXTENSION.length) ||
      isLibraryName(name) || internal && name.endsWith(DOCUMENT_EXTENSION))) {
    throw new Error('文件名无效。只支持 Markdown 文档和图像工坊的文档库。')
  }
}

export function cloudTitle(title: string, copy = 1) {
  const suffix = copy > 1 ? ' ' + copy : ''
  const clean = title.trim().replace(/[\\/:*?"<>|%\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/gu, '-')
  let text = documentTitle(clean, suffix)
  const encoder = new TextEncoder()
  while (encoder.encode(text + DOCUMENT_EXTENSION).length > 255) {
    text = documentTitle(text.slice(0, text.length - suffix.length - 1), suffix)
  }
  return text
}

export function remoteName(title: string, library: boolean) {
  const text = title.trim()
  if (!text || text.length > 80 || /[\\/:*?"<>|%]/.test(text)) {
    throw new Error('请输入 1 至 80 字的文件名，不能包含路径或特殊符号。')
  }
  const name = text + (library ? LIBRARY_EXTENSION : MARKDOWN_EXTENSION)
  checkName(name)
  if (new TextEncoder().encode(library ? name : companion(name)).length > 255) throw new Error('文件名太长，请缩短后重试。')
  return name
}

const nameKey = (name: string) => name.normalize().toLowerCase()

export function suggestCloudCopy(title: string, entries: DavEntry[], linked: (name: string) => boolean) {
  const occupied = new Set(entries.map(item => nameKey(item.name)))
  for (let copy = 2; ; copy++) {
    const suggestion = cloudTitle(title, copy)
    const name = remoteName(suggestion, false)
    if (!occupied.has(nameKey(name)) && !occupied.has(nameKey(companion(name))) && !linked(name)) return suggestion
  }
}

// Treat server hrefs as untrusted. Never send a credential, PUT or DELETE to a
// URL from DAV XML. Only a decoded, direct child's filename can be reused.
export function childName(base: string, href: string, internal = false) {
  if (!href || /[?#\\\u0000-\u001f]|%(?:2f|5c)|(?:^|\/)(?:\.|%2e){1,2}\//i.test(href)) return
  try {
    const directory = new URL(base)
    const child = new URL(href, directory)
    if (child.origin !== directory.origin || child.username || child.password) return
    const path = decodeURIComponent(child.pathname)
    const prefix = decodeURIComponent(directory.pathname)
    if (!path.startsWith(prefix)) return
    const name = path.slice(prefix.length)
    if (!internal || name !== DAV_SETTINGS_FILE) checkName(name, internal)
    return name
  } catch { return }
}

export function strongTag(value?: string | null) {
  return value && /^"[\x21\x23-\x7e]*"$/.test(value) ? value : ''
}

function message(status: number) {
  switch (status) {
    case 401: return '认证失败，请检查用户名和应用密码。'
    case 403: return '没有操作权限，请检查文件夹的读写权限。'
    case 404: return '未找到远端文件或文件夹，请核对地址或刷新列表。'
    case 405: case 501: return '服务器不支持该操作，请检查 WebDAV 路径和允许的方法。'
    case 408: case 504: return '服务器响应超时。'
    case 429: return '请求过于频繁，请稍后再试。'
    case 500: case 502: case 503: return 'WebDAV 服务暂时不可用。'
    case 409: return '目标文件夹不存在或发生冲突，请检查后重试。'
    case 412: return changed
    case 413: return '上传的文件过大，请检查服务器的大小限制。'
    case 423: return '远端文件已锁定，请稍后重试。'
    case 507: return '远端空间不足。'
    default: return 'WebDAV 服务未能完成操作，请刷新后检查。'
  }
}

async function boundedText(response: Response, limit: number, markdown = false) {
  if (!response.body) throw new Error('服务器返回了空内容。')
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: markdown })
  function decode(bytes?: Uint8Array) {
    try { return decoder.decode(bytes, { stream: bytes !== undefined }) }
    catch { throw new Error('远端内容不是有效的 UTF-8 文本。') }
  }
  const tooLarge = '远端响应过大，请使用较小的文件或独立文件夹。'
  let length = 0
  let text = ''
  try {
    if (Number(response.headers.get('content-length')) > limit) throw new Error(tooLarge)
    while (true) {
      const { value, done } = await reader.read()
      if (done) return text + decode()
      length += value.length
      if (length > limit) throw new Error(tooLarge)
      text += decode(value)
    }
  } finally { await reader.cancel().catch(() => {}) }
}

async function request(connection: DavConnection, signal: AbortSignal,
  method: 'PROPFIND' | 'GET' | 'PUT' | 'DELETE', target: string | typeof settingsTarget = '', body?: string, etag?: string) {
  const { base, username, password } = davConnection(connection)
  const name = target === settingsTarget ? DAV_SETTINGS_FILE : target
  if (method !== 'PROPFIND' && target !== settingsTarget) checkName(name, true)
  const markdown = name.endsWith(MARKDOWN_EXTENSION)
  const headers: Record<string, string> = {}
  if (username) headers.Authorization = 'Basic ' + toBase64(new TextEncoder().encode(username + ':' + password))
  if (method === 'PROPFIND') {
    headers.Depth = '1'
    headers['Content-Type'] = 'application/xml; charset=utf-8'
  } else if (method === 'PUT') {
    headers['Content-Type'] = markdown ? 'text/markdown; charset=utf-8' : 'application/json; charset=utf-8'
    if (!etag) headers['If-None-Match'] = '*'
  }
  if (etag) headers[method === 'GET' ? 'If-None-Match' : 'If-Match'] = etag
  const timeout = AbortSignal.timeout(30_000)
  const combined = AbortSignal.any([signal, timeout])
  try {
    const response = await fetch(base + encodeURIComponent(name), {
      method, headers, body, signal: combined, credentials: 'omit', referrerPolicy: 'no-referrer',
      cache: 'no-store', redirect: 'error',
    })
    if (method === 'GET' && etag && response.status === 304) {
      combined.throwIfAborted()
      return { source: '', etag, unchanged: true }
    }
    const allowed = method === 'PROPFIND' ? [207] : method === 'GET' ? [200] : [200, 201, 204]
    if (!allowed.includes(response.status)) {
      if (response.status === 412 && (method === 'DELETE' || method === 'PUT')) {
        const reason = await boundedText(response, 256).catch(() => '')
        combined.throwIfAborted()
        if (reason.trim() === 'Conditional mutation not supported') {
          if (method === 'DELETE' && etag) throw new ConditionalDeleteUnsupported()
          if (target === settingsTarget) throw new Error('服务器不支持带版本校验的写入，无法安全更新系统配置。')
          if (method === 'PUT') throw new Error('服务器不支持带版本校验的写入。请将本地文档另存为新文件。')
        }
      } else await response.body?.cancel().catch(() => {})
      if (target === settingsTarget && method === 'GET' && response.status === 404) throw new MissingSettings()
      const text = 'HTTP ' + response.status + ' · ' + message(response.status)
      if (response.status === 401) throw new DavAuthenticationError(text)
      if (response.status === 412) throw new DavRevisionConflict(text)
      if ([408, 425, 429, 500, 502, 503, 504].includes(response.status) ||
        (response.status >= 520 && response.status <= 524)) {
        throw new DavUnavailableError(text, retryAfterMs(response.headers.get('Retry-After')))
      }
      throw new Error(text)
    }
    const limit = target === settingsTarget ? maxSettingsBytes : method === 'PROPFIND' ? maxListingBytes
      : isLibraryName(name) ? MAX_LIBRARY_BYTES : MAX_DOCUMENT_FILE_BYTES
    const source = method === 'GET' || method === 'PROPFIND' ? await boundedText(response, limit, markdown) : ''
    if ((method === 'PUT' || method === 'DELETE') && response.body) void boundedText(response, 4096).catch(() => {})
    combined.throwIfAborted()
    return { source, etag: strongTag(response.headers.get('etag')) }
  } catch (error) {
    if (signal.aborted) throw signal.reason
    if (timeout.aborted) throw new DavUnavailableError('连接超时，请刷新确认远端状态。')
    if (error instanceof TypeError) throw new DavUnavailableError('无法读取 WebDAV 响应，请检查网络、地址、证书和跨域权限（CORS）。')
    throw error
  }
}

export async function readDavDirectory(connection: DavConnection, signal: AbortSignal) {
  const { base } = davConnection(connection)
  const { source } = await request(connection, signal, 'PROPFIND', '', directoryBody)
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('不支持带文档类型声明的目录响应。')
  const xml = new DOMParser().parseFromString(source, 'application/xml')
  const root = xml.documentElement
  if (root.localName !== 'multistatus' || root.namespaceURI !== 'DAV:') {
    throw new Error('目录响应无效，请使用 WebDAV 地址而非网盘网页地址。')
  }
  const elements = (item: Element, key: string) => Array.from(item.getElementsByTagNameNS('DAV:', key))
  const text = (item: Element, key: string) => elements(item, key)[0]?.textContent?.trim() || ''
  const results = new Map<string, DavEntry>()
  for (const entry of elements(root, 'response')) {
    const name = childName(base, text(entry, 'href'), true)
    if (!name || elements(entry, 'collection').length) continue
    const properties = elements(entry, 'propstat').filter(p => /^HTTP\/\S+\s+200\b/i.test(text(p, 'status')))
    if (!properties.length) continue
    const prop = (key: string) => properties.map(p => text(p, key)).find(Boolean) ?? ''
    const modified = Date.parse(prop('getlastmodified'))
    const size = prop('getcontentlength')
    results.set(name, {
      name, etag: strongTag(prop('getetag')), modified: Number.isFinite(modified) ? modified : null,
      size: /^\d+$/.test(size) && Number.isSafeInteger(Number(size)) ? Number(size) : null,
    })
  }
  const settings = results.get(DAV_SETTINGS_FILE)
  results.delete(DAV_SETTINGS_FILE)
  const documents: DavEntry[] = []
  for (const entry of results.values()) {
    if (isLibraryName(entry.name)) documents.push(entry)
    if (!entry.name.endsWith(MARKDOWN_EXTENSION)) continue
    const meta = results.get(companion(entry.name))
    if (!meta) continue // Never claim unrelated notes, partial uploads or legacy JSON.
    documents.push({
      ...entry, etag: revision(entry.etag, meta.etag),
      modified: Math.max(entry.modified ?? 0, meta.modified ?? 0) || null,
      size: entry.size === null || meta.size === null ? null : entry.size + meta.size,
    })
  }
  documents.sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0) || a.name.localeCompare(b.name))
  return { documents, settings, resources: results }
}

export async function listDav(connection: DavConnection, signal: AbortSignal) {
  return (await readDavDirectory(connection, signal)).documents
}

export async function readDavSettings(connection: DavConnection, signal: AbortSignal) {
  try {
    const file = await request(connection, signal, 'GET', settingsTarget)
    if (file.etag) return file
    // CORS may hide ETag on GET, while PROPFIND still includes it in the XML.
    const { settings } = await readDavDirectory(connection, signal)
    if (!settings?.etag) return file
    const latest = await request(connection, signal, 'GET', settingsTarget)
    if (latest.source !== file.source) throw new DavRevisionConflict(changed)
    return { source: file.source, etag: latest.etag || settings.etag }
  } catch (error) {
    if (error instanceof MissingSettings) return null
    throw error
  }
}

export async function writeDavSettings(connection: DavConnection, source: string, previousTag: string | null, signal: AbortSignal) {
  if (previousTag !== null && !strongTag(previousTag)) throw new Error('服务器未提供强 ETag，无法安全覆盖云端配置。')
  if (new TextEncoder().encode(source).length > maxSettingsBytes) throw new Error('系统配置过大，请精简后重试。')
  await request(connection, signal, 'PUT', settingsTarget, source, previousTag ?? undefined)
}

// One document version tracks both strong HTTP tags. This composite is local
// only. Each conditional request must send the server's tag for that resource.
function revision(markdown: string, config: string) {
  return markdown && config ? markdown + '\n' + config : ''
}
function tags(version = '') {
  const [md, config, extra] = version.split('\n')
  return extra === undefined && strongTag(md) && strongTag(config) ? [md, config] : ['', '']
}
function checkedTag(actual: string, expected: string) {
  if (actual && expected && actual !== expected) throw new DavRevisionConflict(changed)
  return actual || expected
}
const invalidFile = '远端文件内容损坏或格式不匹配，未执行操作。'
export type DavDocument = Extract<DavFile, { kind: 'document' }>

export async function readDavTitle(connection: DavConnection, entry: DavEntry, signal: AbortSignal) {
  checkName(entry.name)
  const result = await request(connection, signal, 'GET', companion(entry.name))
  checkedTag(result.etag, tags(entry.etag)[1])
  return readCompanion(result.source).title
}

async function readPair(connection: DavConnection, entry: DavEntry, signal: AbortSignal, cached?: string) {
  const { name } = entry
  checkName(name)
  const meta = companion(name)
  const [mdTag, configTag] = tags(cached)
  const get = (path: string, tag?: string) => request(connection, signal, 'GET', path, undefined, tag)
  let [md, config] = await Promise.all([get(name, mdTag), get(meta, configTag)])
  if (md.unchanged && config.unchanged) return
  if (md.unchanged) md = await get(name)
  if (config.unchanged) config = await get(meta)
  const [expectedMd, expectedConfig] = tags(entry.etag)
  const etag = revision(checkedTag(md.etag, expectedMd), checkedTag(config.etag, expectedConfig))
  try {
    const document = joinDocument(md.source, config.source)
    return { entry: { ...entry, etag }, source: md.source, config: config.source, kind: 'document' as const, document }
  } catch { throw new Error(invalidFile) }
}

export async function readDav(connection: DavConnection, entry: DavEntry, signal: AbortSignal): Promise<DavFile> {
  if (!isLibraryName(entry.name)) return (await readPair(connection, entry, signal))!
  const file = await request(connection, signal, 'GET', entry.name)
  const etag = checkedTag(file.etag, entry.etag)
  try {
    return { entry: { ...entry, etag }, source: file.source, kind: 'library', file: parseLibraryFile(file.source) }
  } catch { throw new Error(invalidFile) }
}

export function readSyncFile(connection: DavConnection, name: string, signal: AbortSignal): Promise<DavDocument>
export function readSyncFile(connection: DavConnection, name: string, signal: AbortSignal, tag?: string): Promise<DavDocument | undefined>
export async function readSyncFile(connection: DavConnection, name: string, signal: AbortSignal, tag?: string) {
  if (isLibraryName(name)) throw new Error('整库备份请通过导入和导出管理。')
  const file = await readPair(connection, { name, size: null, modified: null, etag: '' }, signal, tag)
  if (!file || file.entry.etag) return file
  // Some CORS servers only expose ETags through DAV:getetag.
  const entry = (await listDav(connection, signal)).find(item => item.name === name)
  if (!entry?.etag) throw new Error('服务器没有提供强 ETag，无法安全同步。可以下载文件或导入为副本。')
  return readPair(connection, entry, signal)
}

export async function createDav(connection: DavConnection, name: string, source: string, signal: AbortSignal) {
  checkName(name)
  const { resources } = await readDavDirectory(connection, signal)
  const meta = isLibraryName(name) ? undefined : companion(name)
  const occupied = new Set([...resources.keys()].map(nameKey))
  const conflict = () => new DavRevisionConflict('远端存在同名文件。请换个文件名，或取消后从列表查看已有文件。', [...resources.values()])
  if (occupied.has(nameKey(name))) throw conflict()
  if (!meta) {
    await request(connection, signal, 'PUT', name, source)
    return
  }
  const pair = splitDocument(source)
  if (occupied.has(nameKey(meta))) {
    // A failed second PUT leaves only the companion. Resume the exact same
    // creation, never overwrite a different or unrelated configuration.
    if (!resources.has(meta) || (await request(connection, signal, 'GET', meta)).source !== pair.config) throw conflict()
  } else {
    await request(connection, signal, 'PUT', meta, pair.config)
  }
  await request(connection, signal, 'PUT', name, pair.markdown)
}

export async function writeSyncFile(connection: DavConnection, file: DavDocument, source: string, signal: AbortSignal) {
  const { name, etag } = file.entry
  const [mdTag, configTag] = tags(etag)
  if (!mdTag || !configTag) throw new Error('服务器未提供强 ETag，请另存新文件。')
  const pair = splitDocument(source, file)
  // A text-only edit doesn't rewrite settings, or vice versa.
  if (pair.markdown !== file.source) await request(connection, signal, 'PUT', name, pair.markdown, mdTag)
  if (pair.config !== file.config) await request(connection, signal, 'PUT', companion(name), pair.config, configTag)
}

async function checkCurrent(connection: DavConnection, file: DavFile, signal: AbortSignal) {
  const { name, etag } = file.entry
  if (!(file.kind === 'document' ? tags(etag)[0] : strongTag(etag))) throw new Error('服务器未提供强 ETag，请另存新文件。')
  const latest = await readDav(connection, { ...file.entry, etag: '' }, signal)
  if (latest.source !== file.source || latest.kind === 'document' && (file.kind !== 'document' || latest.config !== file.config)) {
    throw new DavRevisionConflict(changed)
  }
  const version = latest.entry.etag || (await listDav(connection, signal)).find(entry => entry.name === name)?.etag
  if (version !== etag) throw new DavRevisionConflict(changed)
}

async function removeFile(connection: DavConnection, file: DavFile, signal: AbortSignal, direct = false) {
  const { name, etag } = file.entry
  const [main, metadata] = file.kind === 'document' ? tags(etag) : [etag]
  try {
    await request(connection, signal, 'DELETE', name, undefined, direct ? undefined : main)
  } catch (error) {
    if (!(error instanceof ConditionalDeleteUnsupported)) throw error
    const { base, username } = davConnection(connection)
    throw new DavDeleteConfirmation(base, username, name, etag)
  }
  if (file.kind === 'document') {
    try { await request(connection, signal, 'DELETE', companion(name), undefined, direct ? undefined : metadata) }
    catch { throw new Error('Markdown 已删除，同名配置未能确认删除。请刷新并检查 WebDAV 目录。') }
  }
}

export async function changeDav(connection: DavConnection, file: DavFile, source: string | null, signal: AbortSignal) {
  await checkCurrent(connection, file, signal)
  if (source === null) return removeFile(connection, file, signal)
  if (file.kind === 'document') return writeSyncFile(connection, file, source, signal)
  await request(connection, signal, 'PUT', file.entry.name, source, file.entry.etag)
}
