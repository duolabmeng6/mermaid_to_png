import { onBeforeUnmount, onMounted, shallowRef } from 'vue'
import {
  DAV_PROFILE_KEY, readProfile, removePassword, sameAddress, savedConnection, storePassword,
  writeProfile, type DavProfile, type Remember,
} from '../utils/davCredentials'
import { DavAuthenticationError, davConnection, davSession, listDav, type DavConnection, type DavEntry, type DavSession } from '../utils/webDav'

export function useDavDirectory() {
  const connection = shallowRef<DavSession>()
  const expired = shallowRef(false)
  const entries = shallowRef<DavEntry[]>([])
  const profile = shallowRef(readProfile())
  const restoring = shallowRef(false)
  const saving = shallowRef(false)
  const warning = shallowRef('')
  let restoreTask: AbortController | undefined
  let readAt = -Infinity

  function updateProfile(next?: DavProfile) {
    const previous = profile.value?.credential
    writeProfile(next)
    profile.value = next
    if (previous && previous !== next?.credential) {
      void removePassword(previous).catch(() => {
        warning.value = '登录信息已移除，但无法删除本地密文。请检查浏览器存储权限。'
      })
    }
  }

  function forget(address = false) {
    const saved = profile.value
    if (!saved) return
    warning.value = ''
    try { updateProfile(address ? undefined : { base: saved.base, username: saved.username }) }
    catch { warning.value = '无法清除登录信息，请检查浏览器存储权限。' }
  }

  async function remember(login: DavConnection, choice: Remember, signal?: AbortSignal) {
    const { base, username } = login
    const before = profile.value
    warning.value = ''
    saving.value = true
    let credential: string | undefined
    try {
      if (choice === 'password' && login.password) credential = await storePassword(login)
      signal?.throwIfAborted()
      if (profile.value !== before) throw new Error()
      if (before || choice !== 'none') updateProfile(choice === 'none' ? undefined : { base, username, credential })
    } catch {
      if (credential) void removePassword(credential).catch(() => {})
      signal?.throwIfAborted()
      warning.value = '已连接，但无法保存登录信息。请检查浏览器存储权限，刷新后需重新确认连接。'
    } finally { saving.value = false }
  }

  async function connect(input: DavConnection, signal: AbortSignal, choice: Remember) {
    const login = davConnection(input)
    const saved = profile.value
    const reuse = choice === 'password' && !login.password && saved?.credential && sameAddress(saved, login)
    warning.value = ''
    try {
      const credentials = reuse ? await savedConnection(saved).catch(() => {
        throw new Error('无法读取已保存的密码，请重新输入或忘记密码。')
      }) : login
      const session = await davSession(credentials)
      signal.throwIfAborted()
      if (reuse && saved !== profile.value) throw new Error('登录信息已更改，请重试。')
      const items = await listDav(session, signal)
      signal.throwIfAborted()
      if (saved !== profile.value) throw new Error('登录信息已更改，请重试。')
      if (!reuse) await remember(session, choice, signal)
      else if (saved.paused) updateProfile({ ...saved, paused: false })
      signal.throwIfAborted()
      entries.value = items
      readAt = performance.now()
      expired.value = false
      connection.value = session
    } catch (error) {
      if (reuse && !signal.aborted && saved === profile.value && error instanceof DavAuthenticationError) {
        forget()
        expired.value = true
      }
      throw error
    }
  }

  async function restore() {
    const saved = profile.value
    if (!saved?.credential || saved.paused || !navigator.onLine || restoring.value || connection.value) return
    restoreTask = new AbortController()
    const { signal } = restoreTask
    restoring.value = true
    try { await connect({ ...saved, password: '' }, signal, 'password') }
    catch (error) {
      if (!signal.aborted && !expired.value) warning.value = error instanceof Error ? error.message : '自动连接失败，请重试。'
    } finally {
      if (!signal.aborted) restoring.value = false
    }
  }

  function cancelRestore() {
    restoreTask?.abort()
    restoring.value = false
  }
  function disconnect() {
    const session = connection.value
    cancelRestore()
    expired.value = false
    connection.value = undefined
    entries.value = []
    readAt = -Infinity
    warning.value = ''
    const saved = profile.value
    if (saved?.credential && !saved.paused && (!session || sameAddress(saved, session))) {
      try { updateProfile({ ...saved, paused: true }) }
      catch { warning.value = '已断开，但无法暂停下次自动连接。请检查浏览器存储权限。' }
    }
  }

  function expire(session: DavSession | undefined, error: unknown) {
    if (!session || session !== connection.value || !(error instanceof DavAuthenticationError)) return false
    if (profile.value?.credential && sameAddress(profile.value, session)) forget()
    disconnect()
    expired.value = true
    return true
  }

  async function refresh(signal: AbortSignal) {
    const session = connection.value
    if (!session) return
    const items = await listDav(session, signal)
    if (signal.aborted || connection.value !== session) return
    entries.value = items
    readAt = performance.now()
  }

  function invalidate() { readAt = -Infinity }

  function preferencesChanged(event: StorageEvent) {
    if (event.key !== DAV_PROFILE_KEY && event.key !== null) return
    cancelRestore()
    profile.value = readProfile()
  }
  onMounted(() => {
    window.addEventListener('storage', preferencesChanged)
    window.addEventListener('online', restore)
    void restore()
  })
  onBeforeUnmount(() => {
    cancelRestore()
    window.removeEventListener('storage', preferencesChanged)
    window.removeEventListener('online', restore)
  })

  return { connection, entries, connect, disconnect, expired, expire, refresh, invalidate,
    profile, saving, restoring, remember, forget, warning, isFresh: () => performance.now() - readAt < 10_000 }
}

export function useDavListing(directory: ReturnType<typeof useDavDirectory>) {
  const refreshing = shallowRef(false)
  const error = shallowRef('')
  let listing: AbortController | undefined

  function cancelListing() {
    listing?.abort()
    refreshing.value = false
  }
  async function refresh(afterWrite = false) {
    const session = directory.connection.value
    if (!session) return
    cancelListing()
    listing = new AbortController()
    const { signal } = listing
    error.value = ''
    refreshing.value = true
    try { await directory.refresh(signal) }
    catch (e) {
      if (!signal.aborted && !directory.expire(session, e)) error.value = afterWrite ? '操作已完成，但列表刷新失败，请重新刷新。' :
        e instanceof Error ? e.message : '无法刷新，请重试。'
    } finally { if (!signal.aborted) refreshing.value = false }
  }
  onBeforeUnmount(cancelListing)
  return { refreshing, error, refresh, cancelListing }
}
