<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { WorkDocuments } from '../composables/useWorkDocuments'
import { Cloud, CloudUpload, Download, FileText, Link2Off, Monitor, Split, X } from '@lucide/vue'
import type { DavSync, Resolution, RestoreCheck } from '../composables/useDavSync'
import { cloudTitle } from '../utils/webDav'
import { DOCUMENT_EXTENSION } from '../utils/libraryFile'
import { getThemePreset } from '../data/themePresets'
import { changedSettings, syncPreview } from '../utils/syncPreview'
import { serializeWorkDocument, type WorkDocument } from '../utils/workDocuments'
import { saveBlob } from '../utils/exportDiagram'

const props = defineProps<{
  sync: DavSync
  documents: WorkDocuments
  action: 'bind' | 'compare' | 'unlink' | 'tabs' | 'relink'
  review?: RestoreCheck
  cloud?: { id: string; title: string; suggestion?: string }
}>()
const emit = defineEmits<{ close: []; bound: []; separated: [] }>()
const { active, link, connection, conflict, error, canRequest } = props.sync
const dialog = ref<HTMLDialogElement>()
const owner = props.cloud?.id ?? active.value!.id
const tabs = props.action === 'tabs'
const decision = props.documents.tabConflict
const busy = computed(() => tabs ? props.documents.writing.value : props.sync.isBusy(owner))
const name = ref(props.cloud?.suggestion ?? cloudTitle(props.cloud?.title ?? active.value?.title ?? ''))
const warning = ref(props.cloud?.suggestion ? '云端已有同名文件，请确认新文件名。' : '')
const confirm = ref<Resolution>()
const title = { relink: '核对原云端文件', tabs: '其他标签页也修改了文档', bind: props.cloud ? '保存至云端' : '关联当前文档', unlink: '解除 WebDAV 关联', compare: '选择要保留的版本' }
const versions = computed(() => {
  const local = active.value
  const remote = props.review?.remote ?? (tabs ? decision.value?.other : conflict.value?.remote)
  if (!local || !remote) return []
  return [local, remote].map((doc, index) => {
    const other = index ? local : remote
    return {
      doc, other, text: tabs ? (index ? '其他标签页' : '本页草稿') : (index ? '远端版本' : '本机版本'), icon: index && !tabs ? Cloud : Monitor,
      preview: syncPreview(doc.code, other.code), changes: changedSettings(doc.settings, other.settings),
    }
  })
})
const destination = computed(() => confirm.value === 'local' ? '远端' : '本机')

function download(doc: WorkDocument, label: string) {
  const title = doc.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
  saveBlob(new Blob([serializeWorkDocument(doc)], { type: 'application/json' }), title + '-' + label + DOCUMENT_EXTENSION)
}
function revealChange() {
  dialog.value?.querySelectorAll<HTMLElement>('pre mark').forEach(mark => {
    const pre = mark.parentElement
    if (pre) pre.scrollTop = mark.offsetTop - pre.clientHeight / 3
  })
}
onMounted(() => { dialog.value?.showModal(); revealChange() })
watch(versions, revealChange, { flush: 'post' })
watch(decision, value => {
  if (tabs && value) warning.value = '其他标签页又保存了修改，已更新比较内容，请重新核对。'
})
watch(connection, () => { if (!tabs && props.action !== 'unlink') dialog.value?.close() })
watch(() => active.value?.id, () => dialog.value?.close())

async function keepLocal() {
  if (!props.review || busy.value) return
  if (await props.documents.resolveRestored(owner, props.review.hint)) dialog.value?.close()
  else warning.value = '暂时无法保存，请检查当前文档。'
}

async function submit() {
  if (busy.value) return
  warning.value = ''
  try {
    if (tabs) {
      if (!decision.value || !await props.documents.keepBothTabs(decision.value)) {
        warning.value = '未能保留两份，请核对最新内容和本地容量，必要时先导出本页草稿。'
        return
      }
      emit('separated')
    } else if (props.review) {
      await props.sync.inspectRestore(owner, props.review)
    } else if (props.action === 'bind') {
      if (!await props.sync.bind({ id: owner, title: name.value })) return
      emit('bound')
    } else if (props.action === 'unlink') {
      await props.sync.unlink()
      if (link.value) throw new Error('解除关联失败，请检查本地保存状态。')
    } else if (!await props.sync.resolve(confirm.value ?? 'both')) {
      confirm.value = undefined
      warning.value = error.value ?? '版本已变化，请重新核对后再选择。'
      return
    }
    dialog.value?.close()
  } catch (e) { warning.value = e instanceof Error ? e.message : '操作失败，请重试。' }
}
</script>

<template>
  <dialog ref="dialog" aria-labelledby="sync-title" :class="{ compare: action === 'compare' || tabs || review }" class="sync-dialog"
    @close="emit('close')" @cancel="busy && $event.preventDefault()">
    <form @submit.prevent="submit">
      <header>
        <span class="symbol"><CloudUpload v-if="action === 'bind'" :size="19" />
          <Link2Off v-else-if="action === 'unlink'" :size="19" /><Split v-else :size="19" /></span>
        <h3 id="sync-title">{{ title[action] }}</h3>
        <button type="button" class="quiet" :disabled="busy" aria-label="关闭" @click="dialog?.close()"><X :size="17" /></button>
      </header>
      <template v-if="action === 'bind'">
        <p v-if="cloud">「{{ cloud.title }}」会保留在本地，后续修改自动同步至此 WebDAV 目录。</p>
        <p v-else>上传为新文件并保留本地文档，后续修改自动同步。</p>
        <label class="field">远端文件名
          <span class="name">
            <FileText :size="16" /><input v-model="name" aria-label="远端文件名" :disabled="busy" required maxlength="80" autofocus />
            <small>{{ DOCUMENT_EXTENSION }}</small>
          </span>
        </label>
        <div class="folder" :title="connection?.base">{{ connection?.base }}</div>
        <p v-if="cloud" class="hint">这里只设置云端文件名，不会改动本地标题或覆盖已有文件。</p>
        <p v-else class="hint">停止编辑 3 秒后自动上传名称、源码和出图设置。可在顶部保存状态中关闭。</p>
      </template>
      <template v-else-if="action === 'unlink'">
        <p>解除「{{ active?.title }}」的关联后，修改只保存在本地。两边的文件都会保留。</p>
        <p v-if="link?.dirty" class="warning">还有本机改动没有上传。</p>
      </template>
      <template v-else>
        <template v-if="review">
          <p class="folder" :title="review.hint.name">{{ review.hint.name }}</p>
          <p v-if="review.identical">名称、源码和出图设置完全一致，可以继续同步。</p>
          <p v-else class="warning">{{ review.digest !== review.hint.digest ? '原云端文件已变化。' : '本地有未同步的修改。' }}两份内容不同，继续时将保留两份，不会覆盖云端。</p>
        </template>
        <p v-else-if="tabs && !versions.length">原文档已被移除。你可以将本页草稿存成独立的本地副本。</p>
        <p v-else-if="versions[0]?.preview.line">同步已暂停。已标出源码第 {{ versions[0].preview.line }} 行的首处差异。</p>
        <p v-else>两份源码相同，请核对文档名称和出图设置。</p>
        <div class="versions">
          <section v-for="version in versions" :key="version.text">
              <h4><component :is="version.icon" :size="15" />{{ version.text }}
                <button type="button" class="quiet download" :aria-label="'下载' + version.text"
                  :title="'下载完整' + version.text" @click="download(version.doc, version.text)">
                  <Download :size="14" />下载
                </button>
              </h4>
              <strong :title="version.doc.title" :class="{ highlight: version.doc.title !== version.other.title }">{{ version.doc.title }}</strong>
              <small>
                <span :class="{ highlight: version.doc.settings.theme !== version.other.settings.theme }">{{ getThemePreset(version.doc.settings.theme).name }}</span>
                · {{ version.doc.code.length }} 个字符 ·
                <span :class="{ highlight: version.doc.settings.pngScale !== version.other.settings.pngScale }">PNG {{ version.doc.settings.pngScale }}×</span>
                · <span :class="{ highlight: version.doc.settings.pngPadding !== version.other.settings.pngPadding }">留白 {{ version.doc.settings.pngPadding }}px</span>
              </small>
              <small v-if="version.changes" class="changed">{{ version.changes }}</small>
              <pre tabindex="0" :aria-label="version.text + '源码'">{{ version.preview.before }}<mark v-if="version.preview.line" :class="{ point: !version.preview.mark.trim() }">{{ version.preview.mark }}</mark>{{ version.preview.after || (!version.doc.code ? '空白文档' : '') }}</pre>
              <small v-if="version.preview.clipped">仅展示节选，可下载完整文档。</small>
          </section>
        </div>
        <p v-if="review" class="hint">
          {{ review.identical ? '沿用原来的同步偏好。' : '本地稿将作为独立副本保留。打开云端版本后，只有云端版本继续同步。' }}
          {{ review.hint.auto ? '后续修改会自动上传。' : '已关闭自动上传，请手动同步。' }}
        </p>
        <p v-else-if="tabs" class="hint">原文档与已有的 WebDAV 关联保持不变，本页草稿将存为独立的本地副本。</p>
        <p v-else-if="confirm" class="warning">将用{{ confirm === 'local' ? '本机' : '远端' }}版本覆盖{{ destination }}版本。未合并的{{ destination }}改动将丢失。</p>
        <p v-else class="hint">保留两份会让原文档继续关联远端版本，并打开一份独立的本地副本。</p>
      </template>
      <p v-if="warning" role="alert" class="warning">{{ warning }}</p>
      <footer>
        <template v-if="review">
          <button type="button" :disabled="busy" @click="dialog?.close()">返回</button>
          <button type="button" :disabled="busy" @click="keepLocal">仅保留本地</button>
          <button type="submit" class="primary" :disabled="busy || !canRequest">
            {{ busy ? '再次核对中…' : review.identical ? '继续同步' : '保留两份并打开云端' }}
          </button>
        </template>
        <template v-else-if="tabs">
          <button type="button" :disabled="busy" @click="dialog?.close()">稍后处理</button>
          <button type="submit" class="primary" :disabled="busy">{{ versions.length ? '保留两个版本' : '另存本页草稿' }}</button>
        </template>
        <template v-else-if="action === 'compare'">
          <button v-if="confirm" type="button" :disabled="busy" @click="confirm = undefined">返回比较</button>
          <template v-else>
            <button type="button" :disabled="busy || !canRequest" @click="confirm = 'local'">只用本机版本</button>
            <button type="button" :disabled="busy || !canRequest" @click="confirm = 'remote'">只用远端版本</button>
          </template>
          <button type="submit" :class="confirm ? 'danger' : 'primary'" :disabled="busy || !canRequest">
            {{ busy ? '正在核对…' : confirm ? '确认覆盖' + destination : '保留两个版本' }}
          </button>
        </template>
        <template v-else>
          <button type="button" :disabled="busy" @click="dialog?.close()">取消</button>
          <button type="submit" class="primary" :disabled="busy || (action === 'bind' && (!name.trim() || !canRequest))">
            {{ action === 'unlink' ? '解除关联' : busy ? '正在上传并核对…' : cloud ? '保存至云端' : '上传并关联' }}
          </button>
        </template>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
dialog {
  width: min(458px, 90vw); padding: 22px 24px; border: 1px solid var(--border); border-radius: 18px;
  font: 400 13px/1.65 var(--font-sans); color: var(--text-primary); box-shadow: 0 30px 90px #181f4636;
  white-space: normal; max-height: 90dvh; overflow: auto;
}
dialog::backdrop { background: rgb(19 24 49 / 44%); }
header, h4, footer, .name, .check, button, .symbol { display: flex; gap: 9px; align-items: center; }
h3, h4 { margin: 0; }
h3 { font-size: 17px; flex: 1; }
h4 { font-size: 13px; color: var(--primary-strong); margin-bottom: 9px; }
.download { margin-left: auto; gap: 5px; font-size: 12px; padding: 3px 6px; min-height: 26px; color: var(--text-muted); }
.symbol { padding: 8px; background: #f0efff; color: var(--primary-strong); border-radius: 11px; }
p { margin: 14px 0 18px; color: var(--text-secondary); overflow-wrap: anywhere; }
.field, .check { font-weight: 550; }
.name { margin: 7px 0; border: 1px solid var(--border-strong); border-radius: 9px; padding: 0 11px; color: var(--text-muted); }
.name:focus-within { border-color: var(--primary); box-shadow: 0 0 0 3px #5865ff1a; }
.name input { min-width: 0; flex: 1; height: 38px; font: inherit; color: var(--text-primary); border: 0; outline: none; }
small, .hint, .folder { color: var(--text-muted); font-weight: 400; font-size: 12px; }
.folder, strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.check { margin-top: 20px; cursor: pointer; }
.check input { margin: 0; width: 15px; height: 15px; accent-color: var(--primary-strong); }
.hint { margin: 6px 0 0; }
.warning { color: #995318; background: #fff4e3; border-radius: 9px; padding: 10px 12px; }
footer { justify-content: flex-end; margin-top: 22px; }
button { min-height: 34px; border-radius: 8px; padding: 5px 13px; font: 550 13px var(--font-sans); background: white; color: var(--text-secondary); border: 1px solid var(--border-strong); cursor: pointer; }
.quiet { border: none; padding: 6px; }
button:hover:enabled { background: var(--surface-hover); }
button:disabled { opacity: .6; cursor: default; }
.primary, .danger { color: white; border-color: transparent; background: var(--primary-strong); }
.primary:hover:enabled { background: #433fc3; }
.danger { background: #b82942; }
.danger:hover:enabled { background: #a11d34; }
.compare { width: min(770px, 92vw); }
.versions { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px; margin-bottom: 14px; }
section { display: flex; flex-direction: column; padding: 14px; border-radius: 12px; border: 1px solid var(--border); }
pre {
  position: relative;
  background: var(--surface-soft); border-radius: 7px; margin: 10px 0 0; padding: 10px; font-size: 12px;
  white-space: pre-wrap; overflow-wrap: anywhere; flex: auto; min-height: 72px; max-height: clamp(120px, 29dvh, 265px); overflow: auto; color: var(--text-secondary);
}
mark.point { border-left: 2px solid #ad6605; }
mark, .highlight, .changed { background: #fff0c7; color: #754506; border-radius: 3px; }
.changed { display: block; padding: 2px 6px; margin-top: 4px; }
.compare .primary { margin-left: auto; }
</style>
