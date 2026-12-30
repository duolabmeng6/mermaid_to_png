<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { Globe, ImagePlus, LoaderCircle, Maximize2, ScanLine, ShieldCheck, Sparkles } from '@lucide/vue'
import { useAiGeneration } from '../composables/useAiGeneration'
import { chatCompletion } from '../utils/aiConnection'
import { inspectImage, screenshotMessages, screenshotSource } from '../utils/screenshot'
import { inspectScreenshotFlow } from '../utils/screenshotFlow'
import { assistantDocumentTitle } from '../utils/diagramTitle'
import { pastedImage } from '../utils/imagePaste'
import DiagramIntake from './DiagramIntake.vue'

const props = defineProps<{ file?: File }>()
defineEmits<{ close: []; created: [message: string] }>()
const { request, pending, stop, ready, host, error, configure } = useAiGeneration()
const input = ref<HTMLInputElement>()
const image = shallowRef<Awaited<ReturnType<typeof inspectImage>>>()
const prompt = ref('')
const result = ref('')
const recognized = ref('')
const adjusting = ref(false)
const selected = ref<string[]>([])
const flow = computed(() => inspectScreenshotFlow(result.value))
const correction = computed(() => flow.value?.correct(selected.value))
function preview(source: string) {
  result.value = source
  selected.value = flow.value?.options.map(o => o.id) ?? []
  adjusting.value = false
  error.value = ''
}
const loading = ref(false)
const zoom = ref(false)
const original = computed(() => image.value?.doc)
const title = computed(() => original.value?.title || assistantDocumentTitle(result.value, '截图识别'))
const serial = ref(0)
async function choose(file?: File) {
  if (!file) return
  const id = ++serial.value
  stop()
  prompt.value = ''
  loading.value = true
  image.value = undefined
  zoom.value = false
  recognized.value = ''
  preview('')
  try {
    const data = await inspectImage(file)
    if (serial.value === id) image.value = data
  } catch (e) {
    if (serial.value === id) error.value = (e as Error).message
  } finally { if (serial.value === id) loading.value = false }
}
function select(event: Event) {
  const field = event.target as HTMLInputElement
  void choose(field.files?.[0])
  field.value = ''
}
function generate() {
  if (!image.value || original.value) return
  const messages = screenshotMessages(image.value.url, prompt.value)
  void request(async (settings, signal) => {
    const reply = await chatCompletion(settings, messages, signal).catch((e: Error) => {
      if (/^HTTP (400|415|422)\b/.test(e.message)) {
        throw new Error('服务无法处理这张图片。请确认模型支持图片输入，或裁剪图片后重试。')
      }
      throw e
    })
    signal.throwIfAborted()
    recognized.value = screenshotSource(reply)
    preview(recognized.value)
  })
}
onMounted(() => choose(props.file))
</script>

<template>
  <DiagramIntake heading="截图识别" :session="serial" :title="title" :source="original?.code ?? (adjusting ? '' : result)" :settings="original?.settings"
    :instruction="original ? '检测到工坊源码，已在本地还原' : '把截图或白板照片转成可以继续编辑的图'"
    :error="error" :busy="loading || pending" @close="$emit('close')" @created="$emit('created', $event)"
    @paste.stop="choose(pastedImage($event))" @drop="choose($event.dataTransfer?.files[0])">
    <template #icon><ScanLine :size="21" /></template>
    <template #default="{ saving, confirming }">
      <input ref="input" hidden type="file" accept="image/png,image/jpeg,image/webp" @change="select" />
      <template v-if="image">
        <div class="meta">
          <span>原图 · {{ image.width }} × {{ image.height }}</span>
          <button type="button" :aria-pressed="zoom" @click="zoom = !zoom"><Maximize2 :size="14" />{{ zoom ? '适应窗口' : '原始大小' }}</button>
          <button type="button" :disabled="saving || pending" @click="input?.click()">更换图片</button>
        </div>
        <div class="photo" :class="{ zoom }"><img :src="image.url" alt="本次识别的图片" /></div>
        <div v-if="original" class="info"><ShieldCheck :size="16" />原有源码和排版设置已读取，无需发送给 AI。</div>
        <template v-else-if="result && !adjusting">
          <div class="meta">
            <strong v-if="flow" role="status">{{ flow.steps }} 个步骤 · {{ flow.connections }} 条连线</strong>
            <span v-else>请核对图中文字和连接关系。</span>
            <button v-if="recognized !== result" type="button" :disabled="saving" @click="preview(recognized)">撤销修正</button>
            <button type="button" :data-step-focus="confirming ? null : ''" :disabled="saving" @click="adjusting = true">调整识别要求</button>
          </div>
          <div v-if="flow" class="conditions">箭头文字　{{ flow.conditions.join('、') || '暂无，请核对分支条件' }}</div>
          <div v-if="flow?.options.length" class="suggestion">
            <strong>这些步骤可能是箭头文字</strong>
            <span>勾选需要合并的项，在本地修正，无需重传。</span>
            <div class="choices">
              <label v-for="item in flow.options" :key="item.id">
                <input v-model="selected" type="checkbox" :value="item.id" :disabled="saving" />{{ item.label }}
              </label>
              <button type="button" class="button button--secondary" :disabled="saving || !correction"
                @click="correction && preview(correction)">改为箭头文字</button>
            </div>
            <span v-if="selected.length && !correction">无法安全合并，请调整识别要求。</span>
          </div>
        </template>
        <template v-else>
          <div class="meta">
            <label for="picture-hint">补充要求（选填）</label>
            <button v-if="result" type="button" :disabled="pending" @click="preview(result)">返回上次结果</button>
          </div>
          <textarea id="picture-hint" data-step-focus v-model="prompt" :disabled="pending" maxlength="1000" rows="2" placeholder="例如，只画左边的流程，保留驳回路径"></textarea>
        </template>
      </template>
      <button v-else type="button" class="drop" autofocus data-step-focus :disabled="loading" @click="input?.click()">
        <ImagePlus :size="32" /><strong>{{ loading ? '正在读取图片…' : '点击选择、拖入或粘贴图片' }}</strong>
        <span>PNG、JPEG、WebP · 最多 31 MiB</span>
      </button>
    </template>
    <template #empty>
      <template v-if="pending"><LoaderCircle class="spin" :size="27" />正在识别图中文字和连接关系…</template>
      <template v-else-if="original || (result && !adjusting)">可查看源码或换一张图片。</template>
      <template v-else>
        <ShieldCheck :size="30" color="#168663" /><strong>{{ image ? '请核对图片和补充要求' : '先在本地检查图片' }}</strong>
        <div>有工坊源码的 PNG 会直接还原。<br />普通截图需要支持图片的 AI 模型。</div>
        <span>点「发送并识别」才发送预览图片和补充要求。<br />不附带当前文档和聊天记录，请先遮盖敏感内容。</span>
      </template>
    </template>
    <template #actions>
      <div v-if="ready" class="service"><Globe :size="16" /><span>发送至 {{ host }} · {{ ready.model }}</span></div>
      <div v-else class="service">识别普通图片需要先配置支持图片的模型。</div>
      <button v-if="pending" data-step-focus type="button" class="button button--secondary" @click="stop">停止识别</button>
      <template v-else>
        <button type="button" class="button button--secondary" @click="configure">{{ ready ? '更换模型' : '配置 AI 助手' }}</button>
        <button type="button" class="button button--primary" :disabled="!ready || !image || loading" @click="generate"><Sparkles :size="16" />发送并识别</button>
      </template>
    </template>
  </DiagramIntake>
</template>

<style scoped>
.meta, .meta button, .service, .info, .drop { display: flex; align-items: center; gap: 7px; }
.meta { min-height: 32px; color: var(--text-secondary); }
.meta span, .service, .meta strong, .meta label { margin-right: auto; }
.conditions { margin-top: -10px; overflow-wrap: anywhere; color: var(--text-secondary); line-height: 1.6; }
.suggestion { display: grid; gap: 5px; border-radius: 12px; background: #f4f5ff; padding: 12px 14px; }
.suggestion strong { font-size: 14px; }
.choices, .choices label { display: flex; align-items: center; gap: 6px; }
.choices { flex-wrap: wrap; margin-top: 4px; gap: 8px 15px; }
.choices button { margin-left: auto; }
.choices label { cursor: pointer; min-height: 32px; font-weight: 500; }
.choices input { accent-color: var(--primary-strong); margin: 0; width: 15px; height: 15px; }
.meta button { padding: 6px 8px; color: var(--primary-strong); border: 0; background: none; border-radius: 7px; font-weight: 600; }
.meta button:hover:enabled { background: var(--surface-hover); }
.drop, .photo { min-height: 140px; flex: 1; border-radius: 13px; }
.drop { flex-direction: column; justify-content: center; gap: 13px; background: #f5f6ff; border: 1px dashed #a3a9ef; color: var(--primary-strong); }
.drop:hover { background: #ecefff; border-color: var(--primary-strong); }
.photo { overflow: auto; border: var(--line); }
.photo:not(.zoom) img { width: 100%; height: 100%; object-fit: contain; }
.photo.zoom img { max-width: none; }
strong { font-size: 15px; color: var(--text-primary); }
.service, span { color: var(--text-secondary); }
.service { min-width: 0; }
.service span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.info { color: #087556; }
textarea { flex: none; resize: none; padding: 10px; border-radius: 10px; border: var(--line-strong); line-height: 1.5; color: var(--text-primary); }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(1turn); } }
</style>
