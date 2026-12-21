/** Local-only link. Portable files never carry an account, an upload policy or a sync target. */
export interface UploadReceipt { name: string; digest: string }

export interface DavLink extends UploadReceipt {
  account: string
  syncedAt: string
  auto: boolean
  dirty: boolean
  /** A blank editor draft must never replace the remote file without consent. */
  holdEmpty?: true
}

export async function fingerprint(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

const hash = (text: unknown) => typeof text === 'string' && /^[0-9a-f]{64}$/.test(text)

// Keep only the remote filename and the fingerprint of the acknowledged PUT.
// A malformed local receipt is never grounds to read an arbitrary remote path.
export function storedReceipt(value?: UploadReceipt): UploadReceipt | undefined {
  if (!value) return
  const { name, digest } = value
  if (!hash(digest) || typeof name !== 'string' || !(name.endsWith('.md') && name.length > 3) ||
    /[\\/\u0000-\u001f\u007f]|%(?:2e|2f|5c|25)/i.test(name)) return
  return { name, digest }
}

export function storedLink(value?: DavLink): DavLink | undefined {
  if (!value) return
  const { account, name, digest, syncedAt, auto, dirty } = value
  if (!hash(account) || !storedReceipt(value) ||
    typeof syncedAt !== 'string' || !Number.isFinite(Date.parse(syncedAt)) ||
    typeof auto !== 'boolean' || typeof dirty !== 'boolean') return
  return { account, name, digest, syncedAt, auto, dirty, ...(dirty && value.holdEmpty === true && { holdEmpty: true as const }) }
}

// The baseline is the last common document, including the title and settings.
// Neither server timestamps nor the wall clock of either device decide a winner.
export function syncPlan(base: string, local: string, remote: string, upload: boolean) {
  if (local === remote) return 'equal'
  if (base === local) return 'pull'
  if (base !== remote) return 'conflict'
  return upload ? 'push' : 'pending'
}

export function sameLink(a?: DavLink, b?: DavLink) {
  return a?.account === b?.account && a?.name === b?.name && a?.digest === b?.digest && a?.auto === b?.auto
}
