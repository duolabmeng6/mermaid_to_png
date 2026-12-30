<script setup lang="ts">
import { inject, computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Presentation, Download, FileOutput, ListChecks, Globe, LoaderCircle, ShieldCheck, X } from '@lucide/vue'
import { workflowDescription } from '../utils/libraryWorkflow'
import { workDocumentsKey } from '../composables/useWorkDocuments'
import SopDelivery from './SopDelivery.vue'
import { officeDiagram, type OfficeDiagram } from '../utils/officeDiagram'
import { mountViewer } from '../viewer/player.js'
import { shareHtml } from '../utils/shareHtml'
import { saveBlob } from '../utils/exportDiagram'
import { downloadBase } from '../utils/exportNames'

const props = defineProps<{
  diagram: number; links: number; source: string; svg: string; title: string; background: string; embedDisabled: boolean; imagePayload: (title: string) => string
}>()
defineEmits<{ close: [] }>()
const PresentationDelivery = defineAsyncComponent(() => import('./PresentationDelivery.vue'))
const documents = inject(workDocumentsKey)!
const scenarios = computed(() => documents.active.value?.scenarios?.filter(s => s.diagram === props.diagram).length ?? 0)
const format = ref<'html' | 'sop' | 'ppt'>('html')
const dialog = ref<HTMLDialogElement>()
let saveSop: (() => Promise<boolean>) | undefined
const unsaved = ref(false)
async function close() {
  if (saveSop && !await saveSop()) {
    unsaved.value = true
    return
  }
  dialog.value?.close()
}
const name = ref(props.title)
const caption = computed(() => name.value.trim().replace(/\.html$/i, '').trim() || props.title)
const base = computed(() => downloadBase(caption.value, downloadBase(props.title)))
const chart = shallowRef<OfficeDiagram>()
const includeNotes = ref(false)
const includeSource = ref(false)
const noteCount = computed(() => chart.value?.nodes.filter(node => node.annotation?.note).length ?? 0)
const failure = ref('')
let clearPreview: (() => void) | undefined
function preview(event: Event) {
  const doc = (event.target as HTMLIFrameElement).contentDocument
  if (!doc?.getElementById('diagram')) return
  clearPreview?.()
  clearPreview = mountViewer(doc)
}
onBeforeUnmount(() => clearPreview?.())
const html = computed(() => {
  if (!chart.value) return {}
  try {
    const payload = includeSource.value ? props.imagePayload(caption.value) : ''
    return { payload, page: shareHtml(chart.value, caption.value, includeNotes.value, payload, true) }
  } catch (e) { return { error: (e as Error).message } }
})
const error = computed(() => failure.value || html.value.error)
function download() {
  if (!html.value.page || !chart.value) return
  const file = shareHtml(chart.value, caption.value, includeNotes.value, html.value.payload)
  saveBlob(new Blob([file], { type: 'text/html;charset=utf-8' }), base.value + '.html')
}
watch(() => [props.source, props.svg], () => void close())
onMounted(async () => {
  dialog.value?.showModal()
  try { chart.value = await officeDiagram(props.source, props.svg, props.background) }
  catch (e) { failure.value = (e as Error).message }
})
</script>

<template>
  <dialog ref="dialog" aria-label="分享与交付" @cancel.prevent="close" @close="$emit('close')" @keydown.stop>
    <header><FileOutput :size="21" /><h2>分享与交付</h2>
      <nav aria-label="交付格式">
        <button type="button" :aria-pressed="format === 'html'" @click="format = 'html'"><Globe :size="16" />交互 HTML</button>
        <button type="button" :aria-pressed="format === 'sop'" :disabled="!chart?.starts.length"
          :title="chart?.starts.length ? '从流程图制作标准操作流程' : '仅适用于单向流程图'" @click="format = 'sop'">
          <ListChecks :size="16" />SOP 文档
        </button>
        <button type="button" :aria-pressed="format === 'ppt'" :disabled="!chart" @click="format = 'ppt'">
          <Presentation :size="16" />PowerPoint
        </button>
      </nav>
      <span>只导出当前图 · 文件保存在本机</span>
      <button type="button" class="close" aria-label="关闭分享与交付" @click="close"><X :size="19" /></button>
    </header>
    <div v-if="unsaved" role="alert" class="unsaved">
      未能保存 SOP 草稿，请先下载或重试。
      <button type="button" @click="dialog?.close()">不保存并关闭</button>
    </div>
    <KeepAlive>
      <SopDelivery v-if="chart?.starts.length && format === 'sop'" :page="diagram" @register="saveSop = $event" :chart="chart" :title="title" :source="source" />
      <PresentationDelivery v-else-if="chart && format === 'ppt'" :chart="chart" :title="title" :source="source" :background="background" />
    </KeepAlive>
    <main v-show="format === 'html'">
      <aside>
        <strong class="format"><Globe :size="17" />交互 HTML</strong>
        <p>发送一个文件，收件人用浏览器打开就能查看，无需联网或安装软件。</p>
        <label class="filename">文件名
          <!-- Commit once on change, so typing never rebuilds the diagram or encodes the payload per key. -->
          <span><input v-model.lazy="name" :placeholder="title" maxlength="160" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()" /><b>.html</b></span>
        </label>
        <p v-if="base !== caption" class="actual-name">实际下载名为 {{ base }}.html，网页标题保留原文。</p>
        <label v-if="noteCount"><input v-model="includeNotes" type="checkbox" />包含 {{ noteCount }} 条节点备注</label>
        <label><input v-model="includeSource" type="checkbox" :disabled="embedDisabled" />包含可编辑源码</label>
        <p v-if="embedDisabled">需要分享源码时，请切换到完整脑图。</p>
        <p v-else-if="includeSource">可将 HTML 导回工坊继续编辑。源码保留手写注释和代码内的链接，请先检查。</p>
        <p v-else>仅供查看和互动。勾选后可在工坊重新导入这份 HTML 继续编辑。</p>
        <p v-if="links || scenarios" class="scope">本次不含 {{ workflowDescription(links, scenarios, false, '和 ') }}。换电脑请用「管理文档 → 导出全部文档」。</p>
        <div class="safe"><ShieldCheck :size="16" />不含工坊资料链接、聊天或密钥</div>
      </aside>
      <div class="preview">
        <div class="caption">文件预览 <span>可以直接操作</span></div>
        <iframe v-if="html.page" title="交互 HTML 预览" :srcdoc="html.page" sandbox="allow-same-origin allow-downloads" @load="preview"></iframe>
        <div v-else-if="!error" class="working"><LoaderCircle :size="19" />正在准备图表…</div>
      </div>
    </main>
    <footer v-show="format === 'html'">
      <span v-if="error" role="alert">{{ error }}</span>
      <span v-else-if="chart?.starts.length">可查找节点、放大和演练分支</span>
      <span v-else-if="chart?.kind === 'mind'">可查找节点、放大和折叠分支</span>
      <span v-else>可缩放、平移和查找图中文字</span>
      <button class="button button--secondary" type="button" @click="dialog?.close()">返回编辑</button>
      <button class="button button--primary" type="button" :disabled="!html.page" @click="download"><Download :size="16" />下载交互 HTML</button>
    </footer>
  </dialog>
</template>

<style scoped>
.unsaved { background: #fff2e4; color: #8c4112; padding: 9px 20px; }
.unsaved button { background: white; border: var(--line); color: inherit; border-radius: 7px; padding: 5px 10px; }
aside p.scope { background: #f1f4ff; color: #3d4da7; padding: 10px 12px; border-radius: 9px; }
dialog { padding: 0; width: min(1170px, 95vw); height: min(780px, 94dvh); border: var(--line); border-radius: 18px;
  box-shadow: 0 16px 64px #15234e2b; color: var(--text-primary); font-size: 13px; white-space: normal; }
dialog[open] { display: flex; flex-direction: column; }
dialog::backdrop { background: #13214c5c; }
header, footer, .format, .caption, .safe, .working, label, .filename span, .close { display: flex; align-items: center; gap: 9px; }
header, footer { padding: 14px 20px; }
header { border-bottom: var(--line); color: var(--primary-strong); }
h2 { margin: 0 8px 0 0; font-size: 18px; color: var(--text-primary); }
header span, footer span, p, .caption span, .filename b { color: var(--text-secondary); }
.close { margin-left: auto; padding: 6px; border: none; background: transparent; color: var(--text-secondary); border-radius: 8px; }
.close:hover { background: var(--surface-hover); }
nav, nav button { display: flex; align-items: center; gap: 6px; }
nav { background: #f1f4fa; border-radius: 10px; padding: 4px; margin-right: auto; }
nav button { font: 600 13px var(--font-sans); border: 0; border-radius: 8px; padding: 7px 14px; color: var(--text-secondary); background: transparent; }
nav button[aria-pressed=true] { color: var(--primary-strong); background: white; box-shadow: 0 2px 6px #222d5012; }
nav button:hover:enabled { color: var(--primary-strong); }
nav button:disabled { opacity: .55; cursor: default; }
header .close { margin-left: 12px; }
main { flex: 1; min-height: 0; display: flex; }
aside { flex: none; width: 276px; border-right: var(--line); padding: 20px; overflow: auto; }
.format { color: var(--primary-strong); font-size: 15px; }
p { margin: 9px 0 18px; line-height: 1.7; }
label { font-weight: 600; margin: 12px 0; cursor: pointer; }
.filename { flex-direction: column; align-items: stretch; margin-bottom: 20px; }
.filename span { border: var(--line-strong); border-radius: 9px; padding: 8px; }
.filename input { border: 0; padding: 0; font-size: 14px; flex: 1; min-width: 0; }
.filename b { font-weight: 400; }
.actual-name { margin-top: -12px; overflow-wrap: anywhere; }
input[type=checkbox] { margin: 0; accent-color: var(--primary-strong); width: 16px; height: 16px; }
.safe { color: #217d65; font-size: 12px; gap: 5px; }
.preview { display: flex; flex: 1; flex-direction: column; min-width: 0; background: #f4f6fb; padding: 13px 16px 16px; gap: 11px; }
.caption { font-weight: 650; }
.caption span { font-weight: 400; font-size: 12px; }
iframe, .working { flex: 1; width: 100%; border: var(--line); border-radius: 11px; background: white; }
.working { justify-content: center; }
footer { border-top: var(--line); }
footer span { flex: 1; }
[role=alert] { color: #ad4218; }
</style>
