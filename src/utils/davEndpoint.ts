import { fingerprint } from './davSyncState'
import { DOCUMENT_EXTENSION, LIBRARY_EXTENSION, type LibraryFile } from './libraryFile'
import { companion, MARKDOWN_EXTENSION } from './davMarkdown'
import { documentTitle, type WorkDocument } from './workDocuments'

export interface DavConnection { base: string; username: string; password: string }
export interface DavSession extends DavConnection { account: string }
export interface DavEntry { name: string; size: number | null; modified: number | null; etag: string }
export type DavFile = { entry: DavEntry; source: string } &
  ({ kind: 'library'; file: LibraryFile } | { kind: 'document'; document: WorkDocument; config: string })

export class DavRevisionConflict extends Error {
  constructor(message: string, readonly listing?: DavEntry[]) { super(message) }
}
export class DavAuthenticationError extends Error {}
export class DavUnavailableError extends Error {
  constructor(message: string, readonly retryAfter = 0) { super(message) }
}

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

export function checkName(name: string, internal = false) {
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

export const nameKey = (name: string) => name.normalize().toLowerCase()

export function suggestCloudCopy(title: string, entries: DavEntry[], linked: (name: string) => boolean) {
  const occupied = new Set(entries.map(item => nameKey(item.name)))
  for (let copy = 2; ; copy++) {
    const suggestion = cloudTitle(title, copy)
    const name = remoteName(suggestion, false)
    if (!occupied.has(nameKey(name)) && !occupied.has(nameKey(companion(name))) && !linked(name)) return suggestion
  }
}
