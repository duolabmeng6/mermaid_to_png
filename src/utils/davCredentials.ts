import { davConnection, type DavConnection } from './davEndpoint'

export const DAV_PROFILE_KEY = 'mermaid-image-studio:webdav:v1'
export const DAV_DEFAULTS_KEY = 'mermaid-image-studio:webdav-defaults:v1'
type Address = Pick<DavConnection, 'base' | 'username'>
export interface DavProfile extends Address { credential?: string; paused?: boolean }
export type Remember = 'none' | 'address' | 'password'
export interface DavDefaults { rememberLogin: boolean; createInCloud: boolean }

// Keep device preferences independent of accounts. Changing how new documents
// are created must not restart a connection in another tab.
export function readDavDefaults(): DavDefaults {
  try {
    const saved = JSON.parse(localStorage.getItem(DAV_DEFAULTS_KEY) ?? 'null')
    return { rememberLogin: saved?.rememberLogin !== false, createInCloud: saved?.createInCloud !== false }
  } catch { return { rememberLogin: false, createInCloud: false } }
}

export function saveDavDefault(key: keyof DavDefaults, enabled: boolean) {
  const next = readDavDefaults()
  next[key] = enabled
  localStorage.setItem(DAV_DEFAULTS_KEY, JSON.stringify(next))
  return next
}

export function readProfile(): DavProfile | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(DAV_PROFILE_KEY) ?? 'null')
    if (typeof saved?.base !== 'string' || typeof saved.username !== 'string') return
    const { base, username } = davConnection({ base: saved.base, username: saved.username, password: '' })
    const credential = typeof saved.credential === 'string' && /^[0-9a-f-]{36}$/.test(saved.credential)
      ? saved.credential : undefined
    return { base, username, credential, paused: saved.paused === true }
  } catch { return }
}

export function writeProfile(profile?: DavProfile) {
  if (!profile) return localStorage.removeItem(DAV_PROFILE_KEY)
  const { base, username, credential, paused } = profile
  localStorage.setItem(DAV_PROFILE_KEY, JSON.stringify({ base, username, credential, paused: paused || undefined }))
}

export function sameAddress(a: Address | undefined, b: Address) {
  return a?.base === b.base && a.username === b.username
}

interface EncryptedPassword {
  key: CryptoKey
  iv: Uint8Array<ArrayBuffer>
  ciphertext: ArrayBuffer
}

function transaction<T>(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open('mermaid-image-studio:dav-credentials', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('passwords')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('passwords', mode)
        const operation = request(tx.objectStore('passwords'))
        tx.oncomplete = () => resolve(operation.result)
        tx.onabort = () => reject(tx.error)
      } catch (error) { reject(error) }
      finally { db.close() }
    }
  })
}

const encoder = new TextEncoder()
const binding = (address: Address, id: string) => encoder.encode(JSON.stringify([address.base, address.username, id]))

// Keep credentials out of portable documents and Web Storage. Same-origin code
// can still use the key, so this is only suitable for a trusted browser profile.
export async function storePassword(login: DavConnection) {
  const id = crypto.randomUUID()
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: binding(login, id) },
    key, encoder.encode(login.password))
  await transaction('readwrite', store => store.put({ key, iv, ciphertext }, id))
  return id
}

export function removePassword(id: string) {
  return transaction('readwrite', store => store.delete(id))
}

export async function savedConnection(profile: DavProfile): Promise<DavConnection> {
  const { credential, base, username } = profile
  if (!credential) throw new Error('请重新输入应用密码。')
  const record: EncryptedPassword = await transaction('readonly', store => store.get(credential))
  const { key, iv, ciphertext } = record
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: binding(profile, credential) }, key, ciphertext)
  return davConnection({ base, username, password: new TextDecoder('utf-8', { fatal: true }).decode(bytes) })
}
