import { computed, onBeforeUnmount, onMounted, shallowRef, type Ref } from 'vue'
import type { DavSync } from './useDavSync'
import { createDavRetry } from './davRetry'
import {
  DAV_DEFAULTS_KEY, DAV_PROFILE_KEY, readDavDefaults, readProfile, removePassword, sameAddress,
  saveDavDefault, savedConnection, storePassword,
  writeProfile, type DavProfile, type Remember,
} from '../utils/davCredentials'
import { DavAuthenticationError, DavUnavailableError, davConnection, davSession, type DavConnection, type DavEntry, type DavSession } from '../utils/davEndpoint'

export function useDavDirectory(onRecovered: () => void) {
  const online = shallowRef(navigator.onLine)
  const restoring = shallowRef(false)
  const retry = createDavRetry(() => void restore())
  const retrying = retry.active
  const canRequest = computed(() => online.value && !retry.limited.value && !restoring.value)
  const retryReason = shallowRef('')
  const retryText = computed(() => {
    if (!online.value) return '联网后自动重连'
    const seconds = retry.seconds.value
    if (restoring.value || !seconds) return '正在重连…'
    return (seconds > 120 ? Math.ceil(seconds / 60) + ' 分钟' : seconds + ' 秒') + '后自动重连'
  })
  // Keep the HTTP transport out of local-only sessions. It is never persisted.
  const connection = shallowRef<DavSession & { client: typeof import('../utils/webDav') }>()
  // Manual recovery can run between probes. Background reads and uploads
  // share one session and stop together while the directory reconnects.
  const available = computed(() => canRequest.value && !retrying.value ? connection.value : undefined)
  const expired = shallowRef(false)
  const entries = shallowRef<DavEntry[]>([])
  const hasSettings = shallowRef(false)
  const profile = shallowRef(readProfile())
  const defaults = shallowRef(readDavDefaults())
  const saving = shallowRef(false)
  const warning = shallowRef('')
  let restoreTask: AbortController | undefined
  let manual: AbortSignal | undefined
  let stopped = false
  let readAt = -Infinity

  function unavailable(error: DavUnavailableError) {
    retryReason.value = error.message
    retry.schedule(error.retryAfter)
  }

  function setCreateInCloud(enabled: boolean) {
    try {
      defaults.value = saveDavDefault('createInCloud', enabled)
      warning.value = ''
    } catch { warning.value = '未能保存新建文档的同步偏好，请检查浏览器存储权限。' }
  }

  function updateProfile(next?: DavProfile) {
    const previous = profile.value?.credential
    writeProfile(next)
    profile.value = next
    if (previous && previous !== next?.credential) {
      void removePassword(previous).catch(() => {
        warning.value = '登录信息已移除，但无法删除本地密文。请检查浏览器存储权限。'
      })
    }
    if (defaults.value.rememberLogin !== !!next) {
      try { defaults.value = saveDavDefault('rememberLogin', !!next) }
      catch { warning.value = '浏览器无法保存下次登录时的勾选偏好。' }
    }
  }

  function forget(address = false) {
    const saved = profile.value
    if (!saved) return
    if (!connection.value) cancelRestore()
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
      if (choice === 'password') {
        try { credential = await storePassword(login) }
        catch {
          signal?.throwIfAborted()
          warning.value = '已保存地址和用户名，但浏览器无法加密保存密码。下次连接请重新输入。'
        }
      }
      signal?.throwIfAborted()
      if (profile.value !== before) throw new Error()
      if (choice !== 'none') updateProfile({ base, username, credential })
      else if (before || defaults.value.rememberLogin) updateProfile()
    } catch {
      if (credential) void removePassword(credential).catch(() => {})
      signal?.throwIfAborted()
      warning.value = '已连接，但无法保存登录信息。请检查浏览器存储权限，刷新后需重新确认连接。'
    } finally { saving.value = false }
  }

  async function loginToDirectory(input: DavConnection, signal: AbortSignal, choice: Remember) {
    const login = davConnection(input)
    const saved = profile.value
    const reuse = choice === 'password' && !login.password && saved?.credential && sameAddress(saved, login)
    warning.value = ''
    try {
      const credentials = reuse ? await savedConnection(saved).catch(() => {
        throw new Error('无法读取已保存的密码，请重新输入或忘记密码。')
      }) : login
      const [session, client] = await Promise.all([davSession(credentials), import('../utils/webDav').catch(() => {
        throw new Error('未能加载 WebDAV 组件，请联网刷新后重试。')
      })])
      signal.throwIfAborted()
      if (reuse && saved !== profile.value) throw new Error('登录信息已更改，请重试。')
      const items = await client.readDavDirectory(session, signal)
      signal.throwIfAborted()
      if (saved !== profile.value) throw new Error('登录信息已更改，请重试。')
      if (!reuse) await remember(session, choice, signal)
      else if (saved.paused) updateProfile({ ...saved, paused: false })
      signal.throwIfAborted()
      entries.value = items.documents
      hasSettings.value = !!items.settings
      readAt = performance.now()
      expired.value = false
      stopped = false
      retry.clear(true)
      connection.value = { ...session, client }
    } catch (error) {
      if (reuse && !signal.aborted && saved === profile.value) {
        if (error instanceof DavAuthenticationError) {
          expired.value = true
          forget()
        } else if (manual === signal && error instanceof DavUnavailableError) {
          // Only a previously verified login can resume automatic retries.
          if (saved.paused) updateProfile({ ...saved, paused: false })
          stopped = false
          unavailable(error)
          if (!online.value) retry.pause()
        }
      }
      throw error
    }
  }

  async function connect(input: DavConnection, signal: AbortSignal, choice: Remember) {
    cancelRestore()
    manual = signal
    try { await loginToDirectory(input, signal, choice) }
    finally { if (manual === signal) manual = undefined }
  }

  async function restore() {
    const saved = profile.value
    const session = connection.value
    if (!online.value || restoring.value || expired.value || stopped || manual) return
    if (!session && (!saved?.credential || saved.paused)) return
    const task = new AbortController()
    restoreTask = task
    const { signal } = task
    restoring.value = true
    try {
      if (session) {
        // PROPFIND is read-only. Preserve the session object and any pending
        // verification or conflict. Never replay a failed PUT or DELETE here.
        await refresh(signal)
        if (signal.aborted || session !== connection.value) return
        retry.clear(true)
        onRecovered()
      } else if (saved) {
        await loginToDirectory({ ...saved, password: '' }, signal, 'password')
      }
    } catch (error) {
      if (signal.aborted || expired.value || session && session !== connection.value) return
      if (error instanceof DavUnavailableError) {
        unavailable(error)
        return
      }
      retry.clear()
      stopped = true
      if (handleFailure(session, error)) return
      if (session) {
        connection.value = undefined
        entries.value = []
        invalidate()
      }
      warning.value = error instanceof Error ? error.message : '自动连接失败，请重试。'
    } finally {
      if (restoreTask === task) {
        restoreTask = undefined
        restoring.value = false
      }
    }
  }

  function retryNow() {
    if (canRequest.value) retry.resume()
  }
  // A verified user-initiated save may beat the next scheduled probe.
  function verified(session: DavSession) {
    if (!retrying.value || session !== connection.value || !canRequest.value) return
    retry.clear(true)
    onRecovered()
  }
  function cancelRestore(offline = false) {
    if (offline) retry.pause()
    else retry.clear()
    restoreTask?.abort()
    restoreTask = undefined
    restoring.value = false
  }
  function disconnect() {
    const session = connection.value
    stopped = true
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

  function handleFailure(session: DavSession | undefined, error: unknown) {
    if (!session || session !== connection.value) return false
    if (error instanceof DavUnavailableError && online.value && !restoring.value) unavailable(error)
    if (!(error instanceof DavAuthenticationError)) return false
    if (profile.value?.credential && sameAddress(profile.value, session)) forget()
    disconnect()
    expired.value = true
    return true
  }

  async function refresh(signal: AbortSignal) {
    const session = connection.value
    if (!session) return
    const items = await session.client.readDavDirectory(session, signal)
    if (signal.aborted || connection.value !== session) return
    entries.value = items.documents
    hasSettings.value = !!items.settings
    readAt = performance.now()
  }

  function invalidate() { readAt = -Infinity }

  function networkChanged() {
    if (online.value === navigator.onLine) return
    online.value = navigator.onLine
    if (!online.value) cancelRestore(true)
    else if (retrying.value) retry.resume()
    else void restore()
  }
  function preferencesChanged(event: StorageEvent) {
    if (event.key === DAV_DEFAULTS_KEY || event.key === null) defaults.value = readDavDefaults()
    if (event.key !== DAV_PROFILE_KEY && event.key !== null) return
    cancelRestore()
    const previous = profile.value
    const next = readProfile()
    profile.value = next
    if (connection.value && previous?.credential && sameAddress(previous, connection.value) &&
      (!next || next.paused || !sameAddress(next, previous) || next.credential && next.credential !== previous.credential)) {
      connection.value = undefined
      entries.value = []
      invalidate()
    }
    if (!connection.value && next?.credential && !next.paused) {
      expired.value = false
      stopped = false
      void restore()
    }
  }
  onMounted(() => {
    window.addEventListener('storage', preferencesChanged)
    window.addEventListener('online', networkChanged)
    window.addEventListener('offline', networkChanged)
    void restore()
  })
  onBeforeUnmount(() => {
    cancelRestore()
    window.removeEventListener('storage', preferencesChanged)
    window.removeEventListener('online', networkChanged)
    window.removeEventListener('offline', networkChanged)
  })

  return { connection, available, entries, hasSettings, connect, disconnect, expired, handleFailure, refresh, invalidate,
    online, canRequest, retrying, retryText, retryReason, retryNow, verified,
    profile, defaults, setCreateInCloud, saving, restoring, remember, forget, warning,
    isFresh: () => retrying.value || restoring.value || performance.now() - readAt < 10_000 }
}

export function useDavListing({ directory, titles }: DavSync, open?: Ref<boolean>) {
  const query = shallowRef('')
  const search = shallowRef<HTMLInputElement>()
  const key = computed(() => query.value.trim().toLowerCase())
  const filtered = computed(() => {
    if (open && !open.value) return []
    const files = directory.entries.value
    return key.value ? files.filter(item => titles.matches(item, key.value)) : files
  })
  const refreshing = shallowRef(false)
  const error = shallowRef('')
  const empty = computed(() => {
    if (refreshing.value) return '正在读取目录…'
    if (!key.value) return '这里还没有工坊文档'
    return titles.unknown.value.length ? '已知名称中暂无匹配' : '没有匹配的远端文件'
  })
  const lookup = computed(() => directory.connection.value && key.value && !error.value && !refreshing.value)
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
      if (!signal.aborted && !directory.handleFailure(session, e) && !directory.retrying.value) error.value = afterWrite ? '操作已完成，但列表刷新失败，请重新刷新。' :
        e instanceof Error ? e.message : '无法刷新，请重试。'
    } finally { if (!signal.aborted) refreshing.value = false }
  }
  onBeforeUnmount(cancelListing)
  return { search, query, key, filtered, empty, lookup, refreshing, error, refresh, cancelListing }
}
