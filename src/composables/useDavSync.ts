import { computed, onBeforeUnmount, onMounted, shallowReactive, watch } from 'vue'
import { fingerprint, sameLink, syncPlan, type DavLink, type UploadReceipt } from '../utils/davSyncState'
import { cloudTitle, DavRevisionConflict, DavUnavailableError, remoteName } from '../utils/davEndpoint'
import type { DavDocument } from '../utils/webDav'
import { LIBRARY_KEY, serializeWorkDocument, type WorkDocument } from '../utils/workDocuments'
import { draftPayload } from '../utils/diagramIssue'
import { renderMermaidDiagram } from './useMermaidRenderer'
import { useDavTitles } from './useDavTitles'
import { useDavDirectory } from './useDavDirectory'
import type { WorkDocuments } from './useWorkDocuments'

export interface StorageState {
  kind: 'local' | 'linked' | 'synced' | 'working' | 'paused' | 'pending' | 'conflict' | 'error'
  title: string
}

type Intent = 'check' | 'poll' | 'save' | 'auto'
export type Resolution = 'both' | 'local' | 'remote'
export interface RestoreCheck {
  id: string
  hint: DavLink
  local: string
  remote: WorkDocument
  digest: string
  identical: boolean
  etag: string
}
interface Conflict {
  local: string
  remote: WorkDocument
  digest: string
  etag: string
}

const localError = '请先解决本地保存问题，再同步到 WebDAV。'
const changed = '文档又有变化，请重新检查两个版本。'
const message = (error: unknown) => error instanceof Error ? error.message : '同步失败，请稍后重试。'

function linked(account: string, name: string, digest: string, auto = true): DavLink {
  return { account, name, digest, auto, dirty: false, syncedAt: new Date().toISOString() }
}

export function useDavSync(docs: WorkDocuments, notify: (text: string, type: 'success' | 'error') => void) {
  const { active, library, findDocument, applySync, temporary } = docs
  const directory = useDavDirectory(reconnect)
  const { connection, online, retrying, canRequest } = directory
  const timers = new Map<string, number>()
  const scheduled = new Map<string, string>()
  const jobs = shallowReactive(new Map<string, AbortController>())
  const checking = shallowReactive(new Set<string>())
  const tags = shallowReactive(new Map<string, string | null>())
  const queue = new Map<string, Intent>()
  // A confirmed PUT followed by a failed GET must only be verified on retry.
  const unverified = new Map<string, UploadReceipt>()
  const errors = shallowReactive(new Map<string, string>())
  const conflicts = shallowReactive(new Map<string, Conflict>())
  const currentId = computed(() => library.value.activeId)
  const link = computed(() => active.value?.sync)
  const destination = computed(() => link.value?.account ?? active.value?.pendingUpload)
  const connected = computed(() => !!connection.value && (!destination.value || connection.value.account === destination.value))
  const isBusy = (id: string) => jobs.has(id)
  const problem = (id: string) => errors.get(id)
  const busy = computed(() => isBusy(currentId.value))
  const saving = computed(() => busy.value && !checking.has(currentId.value))
  const uploading = computed(() => jobs.size > checking.size)
  const error = computed(() => problem(currentId.value))
  const conflict = computed(() => conflicts.get(currentId.value))
  function stateOf(doc?: WorkDocument): StorageState {
    const target = doc?.sync
    if (!target) {
      if (doc && checking.has(doc.id)) return { kind: 'working', title: '正在核对原云端文件…' }
      if (doc && isBusy(doc.id)) return { kind: 'working', title: doc.uploadReceipt ? '正在核对云端…' : '正在保存至云端…' }
      if (doc && problem(doc.id)) return { kind: 'error', title: unverified.has(doc.id) ? '云端待核对' : '云端保存失败' }
      if (doc?.pendingUpload) {
        const own = doc.pendingUpload === connection.value?.account
        const pending = doc.uploadReceipt ? '云端待核对' : '待上传'
        const title = !online.value ? '离线 · ' + pending : own ? pending : '待连接原目录'
        return { kind: 'pending', title }
      }
      return { kind: 'local', title: doc && docs.library.value.emptyCanvas === doc.id ? '空白画布 · 修改后保存' : '已保存到本地' }
    }
    const { id } = doc
    if (target.holdEmpty) return { kind: 'paused', title: '空稿仅存本地' }
    if (jobs.has(id) && !checking.has(id)) return { kind: 'working', title: 'WebDAV 同步中…' }
    if (!online.value) return { kind: 'paused', title: target.dirty ? '离线 · 待同步' : '离线 · 已保存' }
    if (conflicts.has(id)) return { kind: 'conflict', title: '版本冲突' }
    if (retrying.value && (!connection.value || connection.value.account === target.account)) {
      return { kind: 'paused', title: directory.restoring.value ? 'WebDAV 正在重连' : 'WebDAV 等待重连' }
    }
    if (directory.restoring.value) return { kind: 'working', title: 'WebDAV 正在连接…' }
    if (directory.expired.value) return { kind: 'paused', title: 'WebDAV 需重连' }
    if (!connection.value || target.account !== connection.value.account) {
      return { kind: 'paused', title: target.dirty ? '待连接同步' : connection.value ? '其他 WebDAV 目录' : 'WebDAV 未连接' }
    }
    if (errors.has(id)) return { kind: 'error', title: '同步失败' }
    if (target.dirty) return { kind: 'pending', title: 'WebDAV 待同步' }
    if (checking.has(id) && !tags.get(id)) return { kind: 'working', title: '正在核对…' }
    if (tags.get(id) === null) return { kind: 'linked', title: '远端有变化' }
    if (!tags.has(id)) return { kind: 'linked', title: '已关联 WebDAV' }
    return { kind: 'synced', title: 'WebDAV 已同步' }
  }

  let composing = false
  let checkAfterDialog = false

  function choosingDocument() {
    return !!document.querySelector('dialog[open], .document-picker.expanded')
  }

  function editing() {
    return composing || choosingDocument() || !!document.querySelector('.inline-node-editor, .document-title input:focus')
  }

  const linkedDocuments = computed(() => {
    const index = new Map<string, WorkDocument>()
    for (const doc of library.value.documents) {
      if (doc.sync && doc.sync.account === connection.value?.account) index.set(doc.sync.name, doc)
    }
    return index
  })
  const byName = (name: string) => linkedDocuments.value.get(name)
  const titles = useDavTitles(directory, byName)
  function cancelTimer(id: string) {
    window.clearTimeout(timers.get(id))
    timers.delete(id)
  }
  function forget(id: string) {
    cancelTimer(id)
    jobs.get(id)?.abort()
    jobs.delete(id)
    checking.delete(id)
    tags.delete(id)
    scheduled.delete(id)
    queue.delete(id)
    unverified.delete(id)
    conflicts.delete(id)
    errors.delete(id)
  }
  function reset() {
    for (const id of [...jobs.keys(), ...timers.keys()]) forget(id)
    errors.clear()
    unverified.clear()
    conflicts.clear()
    tags.clear()
    scheduled.clear()
    checkAfterDialog = false
  }

  // One writer per document. A second explicit save during a slow PUT must
  // send the newer snapshot once, after the first reply has been accounted for.
  function finish(id: string, controller: AbortController) {
    if (jobs.get(id) !== controller) return
    jobs.delete(id)
    checking.delete(id)
    const next = queue.get(id)
    queue.delete(id)
    if (next && !conflicts.has(id)) void run(id, next)
  }

  async function bind({ id, title }: { id: string; title?: string }) {
    const session = connection.value
    if (!session || !online.value) throw new Error('请先连接 WebDAV。')
    if (!canRequest.value) throw new Error('请等待 WebDAV 恢复连接。')
    let pendingUpload = findDocument(id)?.pendingUpload
    const deferred = !!pendingUpload
    if (pendingUpload && pendingUpload !== session.account) throw new Error('这份文档在等待原来的目录。请切换连接，或先取消待上传。')
    const recovering = retrying.value
    if (findDocument(id)?.sync || isBusy(id) || temporary.value) throw new Error(localError)
    const controller = new AbortController()
    const { signal } = controller
    jobs.set(id, controller)
    errors.delete(id)
    try {
      if (!await docs.saveNow()) throw new Error(localError)
      signal.throwIfAborted()
      const doc = findDocument(id)
      if (!doc || doc.sync || doc.pendingUpload !== pendingUpload) throw new Error(changed)
      let receipt = doc.uploadReceipt ?? unverified.get(id)
      const name = title === undefined && receipt ? receipt.name : remoteName(title ?? cloudTitle(doc.title), false)
      if (byName(name)) throw new DavRevisionConflict('本机已有文档关联这个文件，请使用其他文件名。')
      if (receipt?.name !== name) {
        const sent = serializeWorkDocument(doc)
        const digest = await fingerprint(sent)
        signal.throwIfAborted()
        await session.client.createDav(session, name, sent, signal)
        signal.throwIfAborted()
        receipt = { name, digest }
        directory.invalidate()
      }
      unverified.set(id, receipt)
      // A refresh between a successful PUT and its verification must resume
      // the GET, never try to create the same remote file a second time.
      if (doc.uploadReceipt?.name !== name || doc.uploadReceipt.digest !== receipt.digest) {
        if (!await applySync(id, undefined, { kind: 'created', receipt, account: session.account, pendingUpload }, signal)) {
          throw new Error(localError)
        }
        pendingUpload = session.account
        signal.throwIfAborted()
      }
      const file = await session.client.readSyncFile(session, name, signal)
      const verified = serializeWorkDocument(file.document)
      const digest = await fingerprint(verified)
      signal.throwIfAborted()
      if (digest !== receipt.digest) {
        unverified.delete(id)
        throw new DavRevisionConflict('云端内容有变化，请改用其他文件名保存。')
      }
      const next = linked(session.account, name, digest)
      if (!await applySync(id, undefined, { kind: 'ack', link: next, sent: verified, pendingUpload }, signal)) throw new Error(localError)
      signal.throwIfAborted()
      unverified.delete(id)
      tags.set(id, file.entry.etag)
      if (recovering) directory.verified(session)
      const latest = findDocument(id)
      if (latest) {
        const label = latest.sync?.dirty ? '已保存上一版，最新修改待同步' : '已保存至云端，后续自动同步'
        notify((id === currentId.value ? '' : '「' + latest.title + '」') + label, 'success')
      }
      return true
    } catch (e) {
      if (signal.aborted) return false
      if (directory.handleFailure(session, e)) throw e
      if (deferred && (e instanceof DavUnavailableError || !online.value)) return false
      const reason = (unverified.has(id) ? '文件已上传，但未完成核对。' : '') + message(e)
      if (findDocument(id)) errors.set(id, reason)
      if (e instanceof DavRevisionConflict) throw e
      throw new Error(reason)
    } finally { finish(id, controller) }
  }

  async function cancelUpload(id: string) {
    const before = findDocument(id)
    const account = before?.pendingUpload
    if (!account || isBusy(id)) return
    if (!await applySync(id, undefined, { kind: 'cancelUpload', account })) return notify(localError, 'error')
    forget(id)
    notify(before?.uploadReceipt ? '已取消核对，本地和远端文件均保留' : '已取消待上传，文档保留在本地', 'success')
  }

  // Only resume requested creations, never ordinary local documents. Existing
  // remote files are protected by the listing check plus If-None-Match: *.
  const available = computed(() => canRequest.value && !retrying.value ? connection.value : undefined)
  watch(available, async session => {
    if (!session || temporary.value) return
    const waiting = library.value.documents.filter(doc => doc.pendingUpload === session.account)
    for (const { id } of waiting) {
      if (available.value !== session) break
      const upload = async () => {
        const doc = findDocument(id)
        if (available.value !== session || doc?.pendingUpload !== session.account || isBusy(id) || (errors.has(id) && !doc.uploadReceipt)) return
        await bind({ id })
      }
      try {
        // Concurrent tabs may wake up together. Recheck the local snapshot
        // inside bind even when the browser has no Web Locks support.
        if (navigator.locks?.request) await navigator.locks.request(LIBRARY_KEY + ':create:' + id, upload)
        else await upload()
      } catch (e) {
        if (available.value === session && findDocument(id)?.pendingUpload) {
          errors.set(id, message(e))
          notify('「' + findDocument(id)!.title + '」尚未上传，请在保存与同步中检查。', 'error')
        }
      }
    }
  }, { flush: 'post' })

  // Always review first. Confirmation checks the live file once more and
  // commits the local link (or a second document) without writing to WebDAV.
  async function inspectRestore(id: string, expected?: RestoreCheck): Promise<RestoreCheck> {
    const session = connection.value
    const hint = findDocument(id)?.restoreHint
    if (!hint || id !== currentId.value || busy.value || temporary.value) throw new Error(localError)
    if (!session || hint.account !== session.account) throw new Error('请连接原 WebDAV 账号和目录。')
    if (!canRequest.value || !online.value) throw new Error('请联网并等待 WebDAV 恢复连接。')
    const other = byName(hint.name)
    if (other) throw new Error('原文件已关联本机的「' + other.title + '」，这份稿可独立保留。')
    const controller = new AbortController()
    const { signal } = controller
    jobs.set(id, controller)
    checking.add(id)
    try {
      if (!await docs.saveNow()) throw new Error(localError)
      signal.throwIfAborted()
      const current = findDocument(id)
      if (!current || currentId.value !== id || !sameLink(current.restoreHint, hint)) throw new Error(changed)
      const local = serializeWorkDocument(current)
      const file = await session.client.readSyncFile(session, hint.name, signal)
      const remote = file.document
      const source = serializeWorkDocument(remote)
      const digest = await fingerprint(source)
      const etag = file.entry.etag
      signal.throwIfAborted()
      const doc = findDocument(id)
      if (!doc || id !== currentId.value || session !== connection.value || !sameLink(doc.restoreHint, hint) ||
        doc.sync || serializeWorkDocument(doc) !== local) throw new Error(changed)
      const identical = local === source
      if (expected) {
        if (expected.id !== id || !sameLink(expected.hint, hint) || expected.digest !== digest ||
          expected.local !== local || expected.etag !== etag) throw new Error('版本已变化，请返回重新核对。两份文档都已保留。')
        const link = linked(session.account, hint.name, digest, hint.auto)
        if (!await docs.resolveRestored(id, hint, { local, link, remote, signal })) throw new Error(localError)
        tags.set(identical ? id : remote.id, etag)
        notify(identical ? '已恢复 WebDAV 关联' : '已保留本地副本，当前打开的是云端版本', 'success')
      }
      return { id, hint, local, remote, digest, identical, etag }
    } catch (error) {
      if (!signal.aborted) directory.handleFailure(session, error)
      throw error
    } finally { finish(id, controller) }
  }

  async function openRemote(name: string, signal: AbortSignal) {
    const session = connection.value
    if (!session || temporary.value) throw new Error(localError)
    const found = byName(name)
    if (found) {
      if (!await docs.selectDocument(found.id, signal)) throw new Error(localError)
      tags.delete(found.id)
      checkAfterDialog = true
      return
    }
    const file = await session.client.readSyncFile(session, name, signal)
    const digest = await fingerprint(serializeWorkDocument(file.document))
    signal.throwIfAborted()
    const sync = linked(session.account, name, digest)
    if (session !== connection.value || !await docs.importRemote({ ...file.document, sync }, signal)) throw new Error(localError)
    tags.set(file.document.id, file.entry.etag)
    checkAfterDialog = false
    notify('已打开并关联，后续修改自动同步', 'success')
  }

  async function run(id: string, intent: Intent, resolution?: Resolution) {
    const session = connection.value
    const initial = findDocument(id)?.sync
    if (!initial || initial.holdEmpty || !session || session.account !== initial.account || !online.value || temporary.value) return false
    const recovering = retrying.value
    if (recovering && (intent !== 'save' || !canRequest.value)) return false
    const manual = intent === 'save'
    const upload = manual || intent === 'auto'
    if (jobs.has(id)) {
      if (upload && queue.get(id) !== 'save') queue.set(id, intent)
      if (manual && !await docs.saveNow()) notify(localError, 'error')
      return false
    }
    const previous = { ...initial }
    const review = conflicts.get(id)
    if (resolution && !review) return false
    if (review && !manual) return false
    if (intent === 'auto' && (!previous.auto || !previous.dirty)) return false
    if (upload) cancelTimer(id)
    const controller = new AbortController()
    const { signal } = controller
    jobs.set(id, controller)
    if (!upload) checking.add(id)
    else errors.delete(id)
    function ensureCurrent() {
      signal.throwIfAborted()
      const doc = findDocument(id)
      if (!doc || !sameLink(doc.sync, previous)) throw new Error(changed)
      return doc
    }
    function feedback(text: string) {
      if (currentId.value === id) notify(text, 'success')
    }
    function compare(file: DavDocument, digest: string) {
      const local = serializeWorkDocument(ensureCurrent())
      conflicts.set(id, { local, remote: file.document, digest, etag: file.entry.etag })
      if (manual && currentId.value === id) notify(resolution ? changed : '两端都有修改，请先比较版本', 'error')
      return false
    }
    const transfer = async () => {
      signal.throwIfAborted()
      if (upload && !await docs.saveNow()) throw new Error(localError)
      if (ensureCurrent().sync?.holdEmpty) return false
      // Only idle polls use a cached ETag. Explicit saves and refocusing the
      // editor re-read the document, including on servers that reuse tags.
      const tag = intent === 'poll' && !previous.dirty && !errors.has(id) ? tags.get(id) ?? undefined : undefined
      const sent = upload ? serializeWorkDocument(ensureCurrent()) : undefined
      const file = await session.client.readSyncFile(session, previous.name, signal, tag)
      if (!file) return true
      const local = sent ?? serializeWorkDocument(ensureCurrent())
      const remote = serializeWorkDocument(file.document)
      const [here, there] = await Promise.all([fingerprint(local), fingerprint(remote)])
      const current = ensureCurrent()
      const latest = serializeWorkDocument(current)
      let plan = syncPlan(previous.digest, here, there, upload)
      // Confirmations apply only to the two versions the user saw. A newer
      // remote revision might even have reverted to the old baseline.
      const needsReview = resolution
        ? review?.local !== local || latest !== local || review.digest !== there || review.etag !== file.entry.etag
        : plan === 'conflict' || (plan === 'pull' && latest !== local)
      if (needsReview) return compare(file, there)
      if (resolution) {
        plan = resolution === 'local' ? 'push' : 'pull'
      }
      errors.delete(id)
      if (plan === 'pending') {
        conflicts.delete(id)
        return true
      }
      let verified = file.entry.etag
      if (plan === 'pull') {
        // A slow GET may complete after the user started editing a node or
        // typing with an IME. Never replace the source underneath that draft.
        if (!resolution && id === currentId.value && editing()) {
          if (manual) throw new Error('请先完成当前编辑，再同步远端更新。')
          return false
        }
        const next = linked(session.account, previous.name, there, previous.auto)
        if (!await applySync(id, previous, { kind: 'pull', link: next, incoming: file.document,
          expected: local, keepBoth: resolution === 'both' }, signal)) {
          throw new Error(docs.status.value === '已保存' ? changed : localError)
        }
        if (resolution === 'both') notify('已保留两个版本，当前打开的是本地副本', 'success')
        else feedback('已载入 WebDAV 上的新版本')
      } else {
        if (plan === 'push') {
          // Another computer can win between our last read and conditional
          // PUT. Read its version for review, never retry a rejected PUT here.
          let rejected: DavRevisionConflict | undefined
          const { theme, layout, nodeSizing } = current.settings
          const payload = await draftPayload(local, file.document, async source => {
            try {
              await renderMermaidDiagram(source, theme, layout, nodeSizing, { signal, priority: 'export' })
              return true
            } catch { signal.throwIfAborted(); return false }
          })
          if (ensureCurrent().sync?.holdEmpty) return false
          try { await session.client.writeSyncFile(session, file, payload, signal) }
          catch (e) {
            if (!(e instanceof DavRevisionConflict)) throw e
            rejected = e
          }
          directory.invalidate()
          const written = await session.client.readSyncFile(session, previous.name, signal)
          const observed = serializeWorkDocument(written.document)
          if (observed !== local) {
            if (observed === remote) throw rejected ?? new Error(changed)
            return compare(written, await fingerprint(observed))
          }
          verified = written.entry.etag
        }
        if (plan === 'push' || previous.dirty || previous.digest !== here) {
          const next = linked(session.account, previous.name, here, previous.auto)
          if (!await applySync(id, previous, { kind: 'ack', link: next, sent: local }, signal)) throw new Error(localError)
        }
        if (manual) feedback(findDocument(id)?.sync?.dirty ? '上一版已同步，最新修改待上传' : '已保存并同步到 WebDAV')
      }
      tags.set(id, verified)
      conflicts.delete(id)
      if (recovering) directory.verified(session)
      return true
    }
    try {
      // Restored tabs can discover the same offline draft simultaneously.
      // Elect one uploader without holding the library's local write lock.
      if (intent !== 'auto' || !navigator.locks) return await transfer()
      return await navigator.locks.request(LIBRARY_KEY + ':upload:' + id, { ifAvailable: true },
        lock => lock ? transfer() : false)
    } catch (e) {
      if (!signal.aborted && !directory.handleFailure(session, e)) {
        errors.set(id, message(e))
        if (manual) notify('同步未完成，请查看顶部保存状态', 'error')
      }
      return false
    } finally { finish(id, controller) }
  }

  async function confirmEmpty() {
    const id = currentId.value
    if (!link.value?.holdEmpty || !connected.value || !canRequest.value || busy.value) return
    if (!await applySync(id, link.value, { kind: 'confirmEmpty' })) return notify(localError, 'error')
    await run(id, 'save')
  }
  async function save() {
    const id = currentId.value
    if (link.value?.holdEmpty) {
      if (!await docs.saveNow()) return notify(localError, 'error')
      notify('空稿仅存本地。要清空云端文件，请点「确认同步空稿」。', 'success')
      return true
    }
    if (canRequest.value && link.value && connected.value) return run(id, 'save')
    if (!await docs.saveNow() || temporary.value) {
      notify('本地保存未完成，请先导出文档备份。', 'error')
      return false
    }
    let text = '已保存到本地'
    if (active.value?.pendingUpload) {
      if (active.value.uploadReceipt) text += '，等待连接原目录后核对已上传的文件'
      else text += connected.value && !online.value ? '，联网后自动上传' : '，等待连接原目录后上传'
    } else if (link.value) {
      if (!online.value) text += '，联网后可同步'
      else if (retrying.value || directory.restoring.value) text += link.value.auto ? '，重连后自动同步' : '，重连后请点「立即同步」'
      else text += '，请连接原 WebDAV 账号'
    }
    notify(text, 'success')
    return true
  }

  async function setAutomatic(enabled: boolean) {
    if (busy.value || !link.value) return
    if (!await applySync(currentId.value, link.value, { kind: 'auto', enabled })) notify(localError, 'error')
  }
  async function unlink() {
    const id = currentId.value
    if (busy.value || !link.value) return
    if (!await applySync(id, link.value, { kind: 'unlink' })) return notify(localError, 'error')
    forget(id)
    notify('已解除关联，本地和远端文件都已保留', 'success')
  }

  // Track edits across quick document switches without serializing the whole
  // library on every keystroke. Timers never carry credentials or document text.
  watch(() => library.value.documents.map(doc => [doc.id, doc.sync, doc.sync?.auto ? doc.updatedAt : '', doc.sync?.dirty] as const), rows => {
    const ids = new Set(rows.map(row => row[0]))
    for (const id of [...jobs.keys(), ...errors.keys(), ...unverified.keys(), ...conflicts.keys(), ...timers.keys(), ...tags.keys()]) {
      if (!ids.has(id)) forget(id)
    }
    for (const [id, target, updated] of rows) {
      if (!target?.auto || !target.dirty || target.holdEmpty || !online.value || connection.value?.account !== target.account) {
        scheduled.delete(id)
        cancelTimer(id)
      } else if (scheduled.get(id) !== updated) {
        scheduled.set(id, updated)
        cancelTimer(id)
        timers.set(id, window.setTimeout(() => {
          timers.delete(id)
          void run(id, 'auto')
        }, 3000))
      }
    }
  }, { flush: 'post' })

  function checkActive(intent: 'check' | 'poll' = 'check') {
    if (document.hidden || !connected.value || !link.value || busy.value || !online.value || editing() ||
      docs.status.value !== '已保存' || conflicts.has(currentId.value)) return
    void run(currentId.value, link.value.auto && link.value.dirty && !timers.has(currentId.value) ? 'auto' : intent)
  }
  function afterDialogClose() {
    if (choosingDocument()) return
    if (checkAfterDialog) checkActive()
    checkAfterDialog = false
  }
  function reconnect() {
    for (const doc of library.value.documents) {
      if (doc.sync?.auto && doc.sync.dirty && doc.sync.account === connection.value?.account) {
        void run(doc.id, 'auto')
      }
    }
    if (choosingDocument()) checkAfterDialog = !!link.value && connected.value
    else checkActive()
  }
  watch(directory.expired, expired => {
    if (expired) notify('WebDAV 登录已失效，请重新连接。本地文档已保留。', 'error')
  })
  watch(directory.entries, entries => {
    if (!connection.value || !tags.size) return
    const revisions = new Map(entries.map(item => [item.name, item.etag]))
    for (const [name, doc] of linkedDocuments.value) {
      const verified = tags.get(doc.id)
      const latest = revisions.get(name)
      if (!verified || latest === '' || latest === verified) continue
      tags.set(doc.id, null)
      if (doc.id === currentId.value) checkAfterDialog = true
    }
  })
  watch(connection, () => { reset(); if (connection.value) reconnect() }, { flush: 'sync' })
  watch(docs.confirmedInOtherTab, ids => {
    for (const id of ids) forget(id)
    directory.invalidate()
    if (ids.includes(currentId.value)) checkActive()
  }, { flush: 'sync' })
  watch(currentId, () => {
    if (choosingDocument()) checkAfterDialog = !!link.value && connected.value
    else checkActive()
  }, { flush: 'post' })
  const events = new AbortController()
  let interval: number
  onMounted(() => {
    const options = { signal: events.signal }
    window.addEventListener('focus', () => checkActive(), options)
    document.addEventListener('compositionstart', () => { composing = true }, options)
    document.addEventListener('compositionend', () => { composing = false }, options)
    document.addEventListener('visibilitychange', () => checkActive(), options)
    interval = window.setInterval(() => checkActive('poll'), 60_000)
  })
  onBeforeUnmount(() => { reset(); events.abort(); window.clearInterval(interval) })

  return { directory, connection, active, link, connected, busy, saving, isBusy, problem, uploading, stateOf, online, canRequest, error, conflict,
    byName, titles, save, confirmEmpty, cancelUpload, bind, openRemote, inspectRestore, unlink, afterDialogClose,
    setAutomatic, resolve: (choice: Resolution) => run(currentId.value, 'save', choice) }
}

export type DavSync = ReturnType<typeof useDavSync>
