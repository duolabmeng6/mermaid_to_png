<script setup lang="ts">
import { canPrepare } from '../utils/editorInteraction'
import { useLazyDialog } from '../composables/useLazyDialog'
import { Copy, Download, Image, Scan, Check, X } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { saveBlob, getPngOptions, createPngBlob, loadRaster, type pngPlan } from '../utils/exportDiagram'
import { downloadBase } from '../utils/exportNames'
import ExportNameField from './ExportNameField.vue'
import StudioSelect from './StudioSelect.vue'
import { copyPng } from '../utils/copyPng'
import type { DiagramDimensions, PngPadding, PngScale } from '../types/diagram'

const props = defineProps<{
  output: ReturnType<typeof pngPlan> | null
  suggestion: string
  diagramTitle: string
  embedDisabled: boolean
  imagePayload: () => string
  svg: string; dimensions: DiagramDimensions | null; backgroundColor: string; disabled: boolean
}>()
const emit = defineEmits<{ svg: [name: string] }>()
const reduced = computed(() => props.output && props.output.ratio < 1 ? props.output : null)
const filename = defineModel<string>('filename', { required: true })
const documentScale = defineModel<PngScale>('scale', { required: true })
const documentPadding = defineModel<PngPadding>('padding', { required: true })
// Preview, download and automatic size limits are local to this dialog.
// Only a deliberate change of defaults should mark a synced document dirty.
const scale = ref(documentScale.value)
const padding = ref(documentPadding.value)
const changed = computed(() => scale.value !== documentScale.value || padding.value !== documentPadding.value)
function saveDefaults() {
  if (props.disabled || !imageUrl.value) return
  documentScale.value = scale.value
  documentPadding.value = padding.value
}
const { dialog, mounted, show, closed } = useLazyDialog(handleClose, true)
const busy = ref(false)
const imageUrl = ref('')
const error = ref('')
const summary = ref('')
const actualSize = ref(false)
const copying = ref(false)
const copyMessage = ref('')
let previewBlob: Blob | null = null
let revision = 0
const scaleLabels = { 1: '1× 标准', 2: '2× 高清', 3: '3× 超清', 4: '4× 极清' }
const paddingLabels = { 0: '无留白', 16: '16px 紧凑', 32: '32px 适中', 48: '48px 宽松', 64: '64px 加宽' }
const options = computed(() => getPngOptions(props.dimensions, scale.value, padding.value))
const scaleOptions = computed(() => options.value.scales.map(value => ({ value, label: scaleLabels[value] })))
const paddingOptions = computed(() => options.value.paddings.map(value => ({ value, label: paddingLabels[value] })))
const highestAvailableScale = computed(() => options.value.scales.at(-1))

const uses = [
  { name: '微信分享', scale: 2, padding: 16 },
  { name: 'PPT', scale: 3, padding: 32 },
  { name: '打印', scale: 4, padding: 64 },
] as const
function chooseUse(item: typeof uses[number]) {
  const safe = getPngOptions(props.dimensions, item.scale, item.padding)
  scale.value = safe.scale
  padding.value = safe.padding
}

// Keep one small decoded default preview for quick reopens. A large canvas
// can compress to a tiny PNG, so cap the pixel count as well as the blob.
const maxPreviewPixels = 4_000_000
let reusable = false
let expiry: number
let pending: number
function cancelPrepare() { clearTimeout(pending) }

// Decode one small SVG on export intent. Reuse it for scale and padding
// changes, but keep the costly PNG encode behind a pause or a real press.
function schedulePrepare() {
  cancelPrepare()
  if (!canPrepare()) return
  prepareImage()
  pending = window.setTimeout(prepare, 80)
}
const small = computed(() => !props.disabled && props.output && !reduced.value &&
  props.output.width * props.output.height <= maxPreviewPixels && props.svg.length <= 256_000)
let raster: Promise<HTMLImageElement> | undefined
function prepareImage() {
  if (!raster && !reusable && !document.hidden && small.value && props.dimensions) {
    const task = loadRaster(props.svg, props.dimensions)
    raster = task
    task.catch(() => { if (raster === task) raster = undefined })
  }
}
function png(ratio: number, padding: PngPadding) {
  prepareImage()
  return createPngBlob(props.svg, ratio, props.backgroundColor, padding, { image: raster })
}
function prepare() {
  cancelPrepare()
  if (small.value && props.output && !busy.value && !reusable && !dialog.value?.open && !document.hidden)
    void png(props.output.scale, props.output.padding).catch(() => {})
}

function releaseImage() {
  cancelPrepare()
  clearTimeout(expiry)
  reusable = false
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value)
  imageUrl.value = ''
  previewBlob = null
}
function resetActions() {
  copying.value = false
  copyMessage.value = ''
  return ++revision
}
function close() { dialog.value?.close() }
function handleClose() {
  resetActions()
  raster = undefined
  busy.value = false
  if (reusable && !changed.value) expiry = window.setTimeout(releaseImage, 60_000)
  else releaseImage()
}
async function renderPreview(shrink = false) {
  if (props.disabled) return
  const current = resetActions()
  error.value = ''
  summary.value = ''
  actualSize.value = false
  releaseImage()
  if (reduced.value && !shrink) return
  busy.value = true
  try {
    const { blob, size } = await png(reduced.value?.ratio ?? scale.value, padding.value)
    if (current !== revision) return
    previewBlob = blob
    imageUrl.value = URL.createObjectURL(blob)
    reusable = size.width * size.height <= maxPreviewPixels && blob.size <= 1024 * 1024
    summary.value = `${size.width} × ${size.height} px · ${blob.size < 1024 * 1024 ? `${Math.ceil(blob.size / 1024)} KB` : `${(blob.size / 1024 / 1024).toFixed(1)} MB`}`
  } catch (cause) {
    if (current === revision) error.value = cause instanceof Error ? cause.message : '生成 PNG 失败。'
  } finally {
    if (current === revision) busy.value = false
  }
}
const editable = ref(false)
const saving = ref(false)
watch(editable, () => { copyMessage.value = '' })
async function saveEditable() {
  const current = revision
  const blob = previewBlob
  if (!blob || props.embedDisabled || saving.value || props.disabled) return
  saving.value = true
  copyMessage.value = ''
  try {
    const data = props.imagePayload()
    const [{ embedPng }, bytes] = await Promise.all([import('../utils/editablePng'), blob.arrayBuffer()])
    if (current !== revision || !dialog.value?.open || !editable.value) return
    const result = embedPng(new Uint8Array(bytes), data)
    saveBlob(new Blob([result], { type: 'image/png' }), downloadBase(filename.value, props.suggestion) + '.png')
  } catch (cause) {
    if (current === revision) copyMessage.value = cause instanceof Error ? cause.message : '无法写入可编辑源码。'
  } finally { saving.value = false }
}

function open() {
  const next = props.output
  if (!next || props.disabled || dialog.value?.open) return
  editable.value = false
  cancelPrepare()
  clearTimeout(expiry)
  const reuse = reusable && scale.value === next.scale && padding.value === next.padding
  actualSize.value = false
  scale.value = next.scale
  padding.value = next.padding
  // Start decoding before mounting the controls. Keep the launcher focusable
  // so Escape can return to it even while the worker is still encoding.
  if (reuse) resetActions()
  else void renderPreview()
  return show(() => !props.disabled)
}
async function copyImage() {
  if (!previewBlob || copying.value) return
  const current = revision
  copying.value = true
  copyMessage.value = ''
  try {
    await copyPng(previewBlob)
    if (current === revision) copyMessage.value = '图片已复制，可直接粘贴到文档或聊天窗口。'
  } catch (cause) {
    if (current === revision) copyMessage.value = cause instanceof Error ? cause.message : '复制图片失败，请下载 PNG。'
  } finally {
    if (current === revision) copying.value = false
  }
}
onBeforeUnmount(() => { revision++; releaseImage() })
watch([() => props.svg, () => props.backgroundColor, () => props.disabled], () => {
  revision++
  raster = undefined
  busy.value = false
  close()
  releaseImage()
})
watch([scale, padding], () => {
  if (dialog.value?.open) void renderPreview()
})
defineExpose({ open })
</script>

<template>
  <button class="png-check-button" title="PNG 位图，适合聊天分享、Word 和 PPT，点击预览并选择清晰度" type="button" :disabled="disabled"
    @pointerenter="schedulePrepare" @focus="schedulePrepare" @pointerleave="cancelPrepare" @blur="cancelPrepare"
    @pointerdown.left="prepare" @keydown.space="prepare" @click="open">
    <Download :size="15" aria-hidden="true" />导出 PNG
  </button>
  <dialog v-if="mounted" ref="dialog" class="png-preview-dialog" aria-labelledby="png-preview-title" @close="closed">
    <header>
      <Image :size="20" aria-hidden="true" />
      <h3 id="png-preview-title">PNG 导出预览</h3>
      <button type="button" @click="close" autofocus aria-label="关闭" title="关闭"><X :size="18" /></button>
    </header>
    <div class="png-preview-actions">
      <div class="png-options">
        <strong>导出设置</strong>
        <div v-if="highestAvailableScale" class="uses" role="group" aria-label="导出用途">
          <button v-for="item in uses" :key="item.name" type="button"
            :aria-pressed="scale === item.scale && padding === item.padding"
            @click="chooseUse(item)">{{ item.name }}</button>
        </div>
        <ExportNameField v-model="filename" :suggestion="suggestion" extension="png" />
        <div v-if="highestAvailableScale" class="png-quality">
          <div class="png-setting">
            <span>清晰度</span>
            <StudioSelect v-model="scale" label="PNG 清晰度" :options="scaleOptions" />
          </div>
          <div class="png-setting">
            <span>四周留白</span>
            <StudioSelect v-model="padding" label="PNG 四周留白" :options="paddingOptions" />
          </div>
        </div>
        <span v-if="highestAvailableScale && highestAvailableScale < 4">当前图最高支持 {{ highestAvailableScale }}×</span>
        <div class="defaults" v-if="highestAvailableScale" role="status">
          <template v-if="changed">
            <span>仅本次导出</span>
            <button type="button" @click="saveDefaults" :disabled="!imageUrl || disabled"
              title="此文档后续导出的 PNG 和 ZIP 将沿用这组设置，并随文档同步">保存为文档设置</button>
          </template>
          <span v-else><Check :size="14" />已使用文档设置</span>
        </div>
        <div class="output-info">
          <strong v-if="reduced && !busy && !imageUrl">缩小版 {{ reduced.width }} × {{ reduced.height }} px</strong>
          <strong v-else>{{ summary || (error ? '图片生成失败' : '正在生成图片…') }}</strong>
          <span v-if="reduced">仅本次缩小到 {{ (reduced.ratio * 100).toFixed(1) }}%，保留全部内容。</span>
          <span v-if="backgroundColor === 'transparent'">透明背景 · 棋盘格仅用于预览</span>
          <span v-else><i :style="{ backgroundColor }" />背景色 {{ backgroundColor }}</span>
        </div>
        <template v-if="!reduced || imageUrl">
          <label class="embed-option" :title="diagramTitle"><input v-model="editable" type="checkbox" :disabled="embedDisabled"> 包含可编辑源码</label>
          <span v-if="embedDisabled">请切换到完整脑图后再包含源码。</span>
          <span v-else-if="editable">下载原图可导回编辑，复制图片不含源码。文件包含文档标题、源码、出图设置、注释和折叠内容，不含工坊备注和资料链接。转发压缩可能丢失源码。</span>
          <span v-else>普通 PNG 适合分享。想以后导回编辑，请勾选上方选项并下载原图。</span>
        </template>
      </div>
      <footer v-if="reduced && !imageUrl">
        <button type="button" @click="emit('svg', downloadBase(filename, suggestion))"><Download :size="15" />下载原尺寸 SVG</button>
        <button type="button" class="save-editable" :disabled="busy" @click="renderPreview(true)">
          {{ busy ? '正在生成…' : '生成缩小版 PNG' }}
        </button>
      </footer>
      <footer v-else>
        <p v-if="copyMessage" class="copy-message" role="status">{{ copyMessage }}</p>
        <button type="button" :disabled="!imageUrl || copying" @click="copyImage">
          <Copy :size="15" aria-hidden="true" />{{ copying ? '复制中…' : '复制图片' }}
        </button>
        <button v-if="imageUrl && editable" class="save-editable" type="button" :disabled="saving || embedDisabled" @click="saveEditable">
          <Download :size="16" />{{ saving ? '正在打包…' : '下载可编辑 PNG' }}
        </button>
        <a v-else-if="imageUrl" :href="imageUrl" :download="downloadBase(filename, suggestion) + '.png'">
          <Download :size="16" aria-hidden="true" />下载这张 PNG
        </a>
      </footer>
    </div>
    <div class="preview-tools" v-if="!reduced || imageUrl">
      <button type="button" :disabled="!imageUrl" :aria-pressed="actualSize" @click="actualSize = !actualSize">
        <Scan :size="15" aria-hidden="true" />{{ actualSize ? '适应窗口' : '查看原始像素' }}
      </button>
    </div>
    <div class="png-preview-image" :class="{ offer: reduced && !imageUrl, 'is-actual': actualSize, 'is-transparent': backgroundColor === 'transparent' }" :aria-busy="busy">
      <p v-if="busy" role="status">正在生成 PNG，请稍候…</p>
      <p v-else-if="error" role="alert">{{ error }}</p>
      <div v-else-if="reduced && !imageUrl" class="oversize" role="alert">
        <Scan :size="28" /><strong>图表超出 PNG 原尺寸上限</strong>
        <span>需要放大查看细节，可改用 SVG。<br />发到聊天或插入文档，可生成缩小版 PNG。</span>
      </div>
      <img v-else-if="imageUrl" :src="imageUrl" alt="包含背景和四周留白的实际 PNG 导出效果" />
    </div>
  </dialog>
</template>

<style scoped>
.png-check-button, button, a { box-sizing: border-box; min-height: 34px; padding: 8px 12px; border: var(--line-strong); border-radius: 8px; background: var(--surface); color: var(--text-secondary); font: 600 12px var(--font-sans); cursor: pointer; text-decoration: none; white-space: nowrap; }
.png-check-button { display: inline-flex; align-items: center; justify-content: center; gap: 5px; color: white; background: var(--primary-strong); border-color: var(--primary-strong); }
.png-check-button:hover:not(:disabled) { background: #4342ba; }
button:disabled { opacity: .5; cursor: not-allowed; }
button:focus-visible, a:focus-visible { outline: 2px solid #6366f1; outline-offset: 2px; }
.png-preview-dialog {
  width: min(1100px, calc(100vw - 48px));
  height: min(760px, 88dvh);
  padding: 0;
  white-space: normal;
  grid-template: 58px minmax(0, 1fr) 48px / minmax(0, 1fr) 328px;
}
.png-preview-dialog[open] { display: grid; }
header, .preview-tools, .output-info span, button, a { display: flex; align-items: center; gap: 8px; }
header { grid-column: 1 / -1; padding: 0 18px; color: var(--primary-strong); border-bottom: var(--line); }
.png-preview-dialog > header button { margin-left: auto; padding: 7px; border-color: transparent; }
h3 { margin: 0; font-size: 16px; color: var(--text-primary); }
.png-preview-actions {
  grid-area: 2 / 2 / 4 / 3;
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  border-left: var(--line);
  font-size: 14px;
}
.png-options {
  display: flex; flex-direction: column; gap: 12px; padding: 18px;
  min-width: 0; overflow-y: auto; overscroll-behavior: contain;
}
.png-quality, footer { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
footer { padding: 14px 16px; border-top: var(--line); background: var(--surface); }
footer :is(button, a) { padding-inline: 6px; gap: 6px; }
.copy-message { grid-column: 1 / -1; overflow-wrap: anywhere; }
.png-options > span { line-height: 1.6; }
.png-setting { display: grid; gap: 6px; font-size: 13px; color: var(--text-secondary); }
.defaults, .defaults span { display: flex; align-items: center; gap: 5px; }
.defaults { justify-content: space-between; min-height: 28px; font-size: 12px; color: var(--text-muted); }
.png-preview-actions .defaults button { font-size: 12px; min-height: 28px; padding: 4px 8px; border: 0; background: #eef0ff; color: var(--primary-strong); }
.output-info { display: grid; gap: 6px; border-radius: 8px; background: var(--surface-soft); padding: 12px; font-size: 12px; font-variant-numeric: tabular-nums; }
.output-info i { width: 14px; height: 14px; border: var(--line-strong); border-radius: 4px; }
.output-info span, .copy-message, .png-options > span { margin: 0; font-size: 12px; color: var(--text-muted); }
.png-preview-actions :is(button, a) { justify-content: center; min-height: 39px; font-size: 13px; }
dialog button:enabled:hover, .preview-tools button[aria-pressed=true] { background: var(--surface-hover); color: var(--primary-strong); }
.embed-option { display: flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 600; cursor: pointer; }
.embed-option input { accent-color: var(--primary-strong); margin: 0; width: 16px; height: 16px; }
a, .save-editable { color: white; background: var(--primary-strong); border-color: transparent; }
a:hover, dialog .save-editable:enabled:hover { background: #403ec3; color: white; }
.oversize { display: grid; gap: 12px; justify-items: center; margin: auto; text-align: center; line-height: 1.7; color: var(--text-secondary); }
.oversize svg { color: var(--primary-strong); }
.oversize strong { font-size: 17px; color: var(--text-primary); }
.preview-tools { grid-area: 3 / 1; justify-content: center; border-top: var(--line); }
.preview-tools button { border: 0; }
.png-preview-image { grid-area: 2 / 1; overflow: auto; display: flex; padding: 20px; --grid-color: #e7eaf1; }
.png-preview-image.offer { grid-row-end: -1; }
.png-preview-image:not(.is-transparent) { background-color: var(--surface-soft); }
img { flex: none; max-width: 100%; max-height: 100%; margin: auto; object-fit: contain; }
.png-preview-image:not(.is-transparent) img { box-shadow: 0 3px 16px #1f305117; }
.is-actual img { max-width: none; max-height: none; }
.png-preview-image p { margin: auto; padding: 12px; background: var(--surface); font-size: 13px; }
@media (max-height: 800px) {
  .png-options { gap: 9px; padding-block: 14px; }
}
.uses { display:flex; gap:4px }
.png-preview-actions .uses button { flex:1 0 auto; padding:4px; min-height:30px; cursor:pointer }
.uses button[aria-pressed=true] { background:#eef0ff; color:var(--primary-strong); border-color:currentColor }
</style>
