<script setup lang="ts">
import { Download } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { getPngOptions, createDownloadName, createPngBlob } from '../utils/exportDiagram'
import { copyPng } from '../utils/copyPng'
import type { DiagramDimensions, PngPadding, PngScale } from '../types/diagram'

const props = defineProps<{
  svg: string; dimensions: DiagramDimensions | null; backgroundColor: string; disabled: boolean
}>()
const scale = defineModel<PngScale>('scale', { required: true })
const padding = defineModel<PngPadding>('padding', { required: true })
const dialog = ref<HTMLDialogElement | null>(null)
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
const highestAvailableScale = computed(() => options.value.scales.at(-1))

function releaseImage() {
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value)
  imageUrl.value = ''
  previewBlob = null
  copying.value = false
  copyMessage.value = ''
}
function close() { dialog.value?.close() }
function handleClose() {
  // Browsers dispatch close later. A quick reopen may already own a new URL.
  if (dialog.value?.open) return
  revision++
  busy.value = false
  releaseImage()
}
async function renderPreview() {
  if (props.disabled) return
  const current = ++revision
  error.value = ''
  summary.value = ''
  actualSize.value = false
  releaseImage()
  if (!options.value.scales.length) {
    error.value = '原图已超过 PNG 尺寸限制，请改用 SVG 或拆分图表。'
    return
  }
  busy.value = true
  try {
    const { blob, size } = await createPngBlob(props.svg, scale.value, props.backgroundColor, padding.value)
    if (current !== revision) return
    previewBlob = blob
    imageUrl.value = URL.createObjectURL(blob)
    summary.value = `${size.width} × ${size.height} px · ${blob.size < 1024 * 1024 ? `${Math.ceil(blob.size / 1024)} KB` : `${(blob.size / 1024 / 1024).toFixed(1)} MB`}`
  } catch (cause) {
    if (current === revision) error.value = cause instanceof Error ? cause.message : '生成 PNG 失败。'
  } finally {
    if (current === revision) busy.value = false
  }
}
async function open() {
  if (props.disabled || busy.value) return
  const next = options.value
  if (next.scales.length && (next.scale !== scale.value || next.padding !== padding.value)) {
    scale.value = next.scale
    padding.value = next.padding
    await nextTick()
  }
  dialog.value?.showModal()
  await renderPreview()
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
watch([scale, padding], () => {
  if (dialog.value?.open) void renderPreview()
})
</script>

<template>
  <button class="png-check-button" type="button" :disabled="disabled || busy" @click="open"><Download :size="15" aria-hidden="true" />导出 PNG</button>
  <dialog ref="dialog" class="png-preview-dialog" aria-labelledby="png-preview-title" @close="handleClose">
    <header>
      <div><h3 id="png-preview-title">PNG 导出效果</h3><p>{{ summary || (error ? '图片生成失败' : '正在生成图片…') }}</p></div>
      <button type="button" @click="close" autofocus>关闭</button>
    </header>
    <div class="png-preview-actions">
      <label v-if="highestAvailableScale" class="png-setting">
        <span>PNG 清晰度</span>
        <select aria-label="PNG 清晰度" v-model="scale">
          <option v-for="value in options.scales" :key="value" :value="value">{{ scaleLabels[value] }}</option>
        </select>
      </label>
      <label v-if="highestAvailableScale" class="png-setting">
        <span>PNG 留白</span>
        <select aria-label="PNG 四周留白" v-model="padding">
          <option v-for="value in options.paddings" :key="value" :value="value">{{ paddingLabels[value] }}</option>
        </select>
      </label>
      <span v-if="highestAvailableScale && highestAvailableScale < 4">当前图最高支持 {{ highestAvailableScale }}×</span>
      <button type="button" :disabled="!imageUrl" :aria-pressed="actualSize" @click="actualSize = !actualSize">{{ actualSize ? '适应窗口' : '查看原始像素' }}</button>
      <span>棋盘格表示透明区域，不会出现在图片中。</span>
      <button type="button" :disabled="!imageUrl || copying" @click="copyImage">{{ copying ? '复制中…' : '复制图片' }}</button>
      <a v-if="imageUrl" :href="imageUrl" :download="createDownloadName('png')">下载这张 PNG</a>
    </div>
    <p v-if="copyMessage" class="copy-message" role="status">{{ copyMessage }}</p>
    <div class="png-preview-image" :class="{ 'is-actual': actualSize }" :aria-busy="busy">
      <p v-if="busy" role="status">正在生成 PNG，请稍候…</p>
      <p v-else-if="error" role="alert">{{ error }}</p>
      <img v-else-if="imageUrl" :src="imageUrl" alt="包含背景和四周留白的实际 PNG 导出效果" />
    </div>
  </dialog>
</template>

<style scoped>
.png-check-button, button, a { box-sizing: border-box; min-height: 34px; padding: 8px 12px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface); color: var(--text-secondary); font: 600 12px var(--font-sans); cursor: pointer; text-decoration: none; white-space: nowrap; }
.png-check-button { display: inline-flex; align-items: center; justify-content: center; gap: 5px; color: white; background: var(--primary-strong); border-color: var(--primary-strong); }
.png-check-button:hover:not(:disabled) { background: #4342ba; }
button:disabled { opacity: .5; cursor: not-allowed; }
button:focus-visible, a:focus-visible { outline: 2px solid #6366f1; outline-offset: 2px; }
.png-preview-dialog { box-sizing: border-box; width: min(1100px, calc(100vw - 32px)); max-height: 90dvh; padding: 0; border: 1px solid var(--border-strong); border-radius: 12px; color: var(--text-primary); background: var(--surface); }
.png-preview-dialog::backdrop { background: rgb(20 24 40 / 55%); }
header { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 16px; }
h3 { margin: 0; font-size: 16px; }
header p { margin: 6px 0 0; font-size: 12px; color: var(--text-faint); }
.png-preview-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 0 16px 12px; }
.png-setting { display: inline-flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 650; color: var(--text-secondary); }
.png-setting select { min-width: 110px; min-height: 34px; padding: 7px 26px 7px 9px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface); color: var(--text-secondary); font: 600 12px var(--font-sans); }
.png-setting select:focus-visible { outline: 2px solid #6366f1; outline-offset: 2px; }
.png-preview-actions span { font-size: 11px; color: var(--text-faint); }
a { margin-left: auto; color: #fff; background: #5553d8; }
.copy-message { margin: 0; padding: 0 16px 12px; font-size: 12px; line-height: 1.5; }
.png-preview-image { overflow: auto; max-height: 64dvh; min-height: 100px; padding: 16px; --grid-color: #e7e8ed; text-align: center; }
img { display: block; width: auto; height: auto; max-width: 100%; max-height: 60dvh; margin: auto; }
.is-actual img { max-width: none; max-height: none; }
.png-preview-image p { padding: 12px; background: var(--surface); font-size: 13px; }
</style>
