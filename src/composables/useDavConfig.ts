import { computed, onBeforeUnmount, onMounted, shallowRef, watch, type ShallowRef } from 'vue'
import { readAiSettings, type AiSettings } from '../utils/aiSettings'
import { readDavDefaults } from '../utils/davCredentials'
import { applySystemConfig, decodeSettings, encodeSettings, systemConfig, type SystemConfig } from '../utils/davSettings'
import { CONFIG_LINK_KEY, configLink, configPlan, requiresReview, type ConfigLink } from '../utils/configSync'
import { fingerprint } from '../utils/davSyncState'
import { DavRevisionConflict, DavUnavailableError } from '../utils/davEndpoint'
import { useAiPrompt } from './useAiPrompt'
import type { useDavDirectory } from './useDavDirectory'

type Action = 'upload' | 'download'
interface Review {
  action: Action; local: string; remote: string; useKey: boolean
  base?: string; model?: string; hasKey: boolean; customPrompt: boolean; createInCloud: boolean
  removeKey: boolean; changeService: boolean
}
const hash = (config: SystemConfig) => fingerprint(JSON.stringify(config))
const changed = '配置已变化，请重新核对后再操作。'

export function useDavConfig(directory: ReturnType<typeof useDavDirectory>, ai: ShallowRef<AiSettings | null>,
  notify: (message: string, type: 'success' | 'error') => void) {
  const { connection, defaults, hasSettings, retrying, canRequest } = directory
  const { systemPrompt, refresh } = useAiPrompt()
  const link = shallowRef(configLink(''))
  const busy = shallowRef<Action | 'auto'>()
  const review = shallowRef<Review>()
  const status = shallowRef('')
  const warning = shallowRef(false)
  const available = computed(() => !!connection.value && canRequest.value && !retrying.value)
  const local = computed(() => systemConfig(ai.value, systemPrompt.value, defaults.value.createInCloud, link.value.includeKey))
  const hasKey = computed(() => !!ai.value?.remember && !!ai.value?.apiKey)
  let timer: number | undefined
  let controller: AbortController | undefined
  let pending = false
  let nextCheck = 0
  let deferred = false

  function message(text: string, issue = false, background = false) {
    if (background && text !== status.value && !document.querySelector('.system-settings[open]')) {
      notify(text, issue ? 'error' : 'success')
    }
    status.value = text
    warning.value = issue
  }
  function store(value: ConfigLink) {
    try {
      localStorage.setItem(CONFIG_LINK_KEY, JSON.stringify(value))
      link.value = value
    } catch { throw new Error('无法保存同步偏好，请检查本站存储权限。') }
  }
  function cancel() {
    window.clearTimeout(timer)
    controller?.abort()
    controller = undefined
    review.value = undefined
    busy.value = undefined
    pending = false
  }
  function setOption(key: 'automatic' | 'includeKey', enabled: boolean) {
    if (!connection.value) return
    try {
      store({ ...link.value, [key]: enabled })
      cancel()
      message('')
      schedule()
    } catch (e) { message((e as Error).message, true) }
  }
  async function transfer(intent: Action | 'auto', approved?: Review) {
    const session = connection.value
    if (!session || !available.value || busy.value || (review.value && !approved)) return
    const prefs = link.value
    const auto = intent === 'auto'
    if (auto && !prefs.automatic) return
    if (auto && Date.now() < nextCheck) return
    deferred = false
    const here = local.value
    const task = new AbortController()
    controller = task
    const { signal } = task
    busy.value = intent
    review.value = undefined
    function guard() {
      signal.throwIfAborted()
      if (connection.value !== session || link.value !== prefs || local.value !== here) throw new Error(changed)
    }
    try {
      const file = await session.client.readDavSettings(session, signal)
      guard()
      nextCheck = 0
      hasSettings.value = !!file
      const there = file && await decodeSettings(file.source)
      const localHash = await hash(here)
      const remoteHash = there ? await hash(there) : undefined
      guard()
      if (approved && (approved.action !== intent || approved.local !== localHash || approved.remote !== remoteHash)) {
        throw new Error(changed)
      }
      const action = auto ? configPlan(prefs, localHash, remoteHash) : intent
      if (action === 'missing') return message('云端配置已移除。需要重新创建时，请手动上传。', true, true)
      if (action === 'choose') return message('云端已有不同的配置，请先下载或手动上传。', true, true)
      if (action === 'conflict') return message('两端配置都已修改，自动同步已暂停。请选上传或下载。', true, true)
      if (action === 'equal' || action === 'upload' && remoteHash === localHash) {
        if (prefs.last?.local !== localHash || prefs.last.remote !== remoteHash) {
          store({ ...prefs, last: { local: localHash, remote: localHash, at: Date.now() } })
        }
        return message('系统配置已同步')
      }
      if (auto && there && requiresReview(action, here, there)) {
        return message(action === 'download' ? '云端模型服务或密钥已变更，请手动下载确认。' :
          '自动上传会移除云端模型或密钥，请手动上传确认。', true, true)
      }
      if (action === 'download' && !there) return message('此目录还没有系统配置，请先在原设备上传。', true)
      if (!auto && !approved && there && remoteHash) {
        const target = action === 'download' ? there : here
        review.value = {
          action, local: localHash, remote: remoteHash, useKey: prefs.includeKey,
          base: target.assistant?.base, model: target.assistant?.model,
          hasKey: !!target.assistant?.apiKey, customPrompt: !!target.prompt, createInCloud: target.createInCloud,
          removeKey: action === 'upload' && !!there.assistant?.apiKey && !here.assistant?.apiKey,
          changeService: action === 'download' && !!ai.value && ai.value.base !== there.assistant?.base,
        }
        return
      }
      if (action === 'download' && there && remoteHash) {
        // Don't replace a draft in settings or change the service during a conversation.
        if (auto && document.querySelector('.system-settings[open], #ai-chat:not([hidden])')) {
          deferred = true
          return message('云端配置有更新，关闭设置和助手后再同步，或点「下载系统配置」。')
        }
        const includeKey = approved?.useKey ?? prefs.includeKey
        applySystemConfig(there, includeKey)
        defaults.value = readDavDefaults()
        refresh()
        ai.value = readAiSettings()
        const next = systemConfig(ai.value, systemPrompt.value, defaults.value.createInCloud, includeKey)
        const digest = await hash(next)
        signal.throwIfAborted()
        store({ ...prefs, includeKey, last: { local: digest, remote: remoteHash, at: Date.now() } })
        message('已下载并应用系统配置', false, auto)
      } else {
        const source = await encodeSettings(here)
        guard()
        await session.client.writeDavSettings(session, source, file?.etag ?? null, signal)
        const saved = await session.client.readDavSettings(session, signal)
        signal.throwIfAborted()
        if (saved?.source !== source) throw new Error('未能核对上传结果，请重新检查云端配置。')
        hasSettings.value = true
        store({ ...prefs, last: { local: localHash, remote: localHash, at: Date.now() } })
        message('系统配置已上传')
      }
    } catch (error) {
      if (signal.aborted) return
      // A failing config file needn't interrupt document transfers or start a
      // rapid loop of successful directory probes and failing file reads.
      if (error instanceof DavUnavailableError) nextCheck = Date.now() + Math.max(30_000, error.retryAfter)
      else if (directory.handleFailure(session, error)) return
      const reason = error instanceof DavRevisionConflict ? changed :
        error instanceof Error ? error.message : '系统配置同步失败，请重试。'
      message(reason, true, auto)
    } finally {
      if (controller === task) {
        controller = undefined
        busy.value = undefined
        if (pending) schedule()
      }
    }
  }

  function schedule(delay = 1200) {
    window.clearTimeout(timer)
    pending = false
    if (!available.value || !link.value.automatic || review.value) return
    if (busy.value) { pending = true; return }
    timer = window.setTimeout(() => void transfer('auto'), Math.max(delay, nextCheck - Date.now()))
  }
  function loadLink() {
    cancel()
    nextCheck = 0
    deferred = false
    link.value = configLink(connection.value?.account ?? '')
    message('')
    schedule(100)
  }
  watch(connection, loadLink, { flush: 'sync' })
  watch(available, ready => { if (ready) schedule(100); else cancel() })
  watch([ai, systemPrompt, () => defaults.value.createInCloud], () => {
    if (busy.value === 'download' || review.value) return
    if (link.value.automatic) schedule()
    if (link.value.last) message('本机配置已更新')
  })
  const events = new AbortController()
  let interval: number
  onMounted(() => {
    window.addEventListener('storage', event => {
      if (event.key === CONFIG_LINK_KEY || event.key === null) loadLink()
    }, { signal: events.signal })
    const check = () => { if (!document.hidden && !busy.value) schedule(300) }
    document.addEventListener('visibilitychange', check, { signal: events.signal })
    interval = window.setInterval(check, 60_000)
  })
  onBeforeUnmount(() => { cancel(); events.abort(); window.clearInterval(interval) })

  return { link, status, warning, busy, available, hasKey, hasSettings, review, setOption, transfer,
    resume: () => { if (deferred) schedule(150) },
    dismiss: () => { if (review.value || busy.value && busy.value !== 'auto') cancel() } }
}

export type DavConfig = ReturnType<typeof useDavConfig>
