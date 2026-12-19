<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { CheckCircle2, Eye, EyeOff, LoaderCircle, Settings2, Trash2, X } from '@lucide/vue'
import AiModelPicker from './AiModelPicker.vue'
import {
  aiProviders, apiBase, chatCompletion, defaultAiSettings, fetchAiModels, needsApiKey, preferredModel,
  saveAiSettings, type AiSettings,
} from '../utils/aiConnection'

const props = defineProps<{ settings: AiSettings | null }>()
const emit = defineEmits<{ close: []; saved: [settings: AiSettings | null] }>()
const dialog = ref<HTMLDialogElement>()
const draft = reactive({ ...(props.settings ?? defaultAiSettings()) })
const normalized = computed(() => {
  try { return apiBase(draft.base) } catch { return '' }
})
const provider = computed(() => aiProviders.find(item => item.base === normalized.value))
const requiredKey = computed(() => !!normalized.value && needsApiKey(normalized.value))
const models = ref<string[]>([])
const modelError = ref('')
const loading = ref(false)
const testing = ref(false)
const connected = ref(false)
const error = ref('')
const showKey = ref(false)
const removing = ref(false)
let manual = !!props.settings?.model
let timer: number | undefined
let lookup: AbortController | undefined
let test: AbortController | undefined

function resetTest() {
  test?.abort()
  testing.value = connected.value = removing.value = false
  error.value = ''
}

function resetModels() {
  resetTest()
  window.clearTimeout(timer)
  lookup?.abort()
  models.value = []
  modelError.value = ''
  loading.value = false
}

function changeBase(value: string) {
  if (draft.base === value) return
  resetModels()
  // Never forward a key from the previous service, including when editing a URL.
  draft.base = value
  draft.apiKey = ''
  draft.remember = showKey.value = manual = false
  draft.model = provider.value?.model ?? ''
}
function onKey() {
  resetModels()
  if (draft.apiKey.trim() && normalized.value) {
    loading.value = true
    timer = window.setTimeout(loadModels, 650)
  }
}

async function loadModels() {
  resetModels()
  lookup = new AbortController()
  const { signal } = lookup
  loading.value = true
  try {
    const available = await fetchAiModels(draft, signal)
    if (signal.aborted) return
    models.value = available
    if (!manual) draft.model = preferredModel(available, draft.model)
  } catch (e) {
    if (!signal.aborted) modelError.value = (e as Error).message + ' 也可手动输入模型。'
  } finally {
    if (!signal.aborted) loading.value = false
  }
}

async function testConnection() {
  resetTest()
  test = new AbortController()
  const { signal } = test
  testing.value = true
  try {
    await chatCompletion(draft, [{ role: 'user', content: 'Reply only with OK.' }], signal)
    if (!signal.aborted) connected.value = true
  } catch (e) {
    if (!signal.aborted) error.value = (e as Error).message
  } finally {
    if (!signal.aborted) testing.value = false
  }
}

function save(remove = false) {
  try {
    const value = saveAiSettings(remove ? null : draft)
    resetModels()
    emit('saved', value)
    dialog.value?.close()
  } catch (e) { error.value = (e as Error).message }
}
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(resetModels)
</script>

<template>
  <dialog ref="dialog" class="ai-settings" aria-labelledby="ai-settings-title" @close="emit('close')">
    <form novalidate @submit.prevent="save()">
      <header>
        <span class="panel-icon panel-icon--purple"><Settings2 :size="20" /></span>
        <div><h2 id="ai-settings-title">系统设置</h2><p>AI 助手 · OpenAI 兼容对话接口</p></div>
        <button type="button" class="icon" aria-label="关闭设置" @click="dialog?.close()"><X :size="18" /></button>
      </header>
      <div class="fields">
        <div class="field">
          <strong>模型服务</strong>
          <div class="providers" role="group" aria-label="模型服务预设">
            <button v-for="item in aiProviders" :key="item.base" type="button" :aria-pressed="provider?.base === item.base"
              @click="changeBase(item.base)">{{ item.name }}</button>
            <button type="button" :aria-pressed="!provider" @click="provider && changeBase('')">自定义</button>
          </div>
        </div>
        <label class="field">
          <strong>接口地址 <span>Base URL</span></strong>
          <input type="url" aria-label="接口地址" autocomplete="off" spellcheck="false" :value="draft.base"
            placeholder="https://example.com/v1" @input="changeBase(($event.target as HTMLInputElement).value)" />
        </label>
        <div class="field">
          <label for="ai-key"><strong>API 密钥 <span>{{ requiredKey ? 'API Key' : '可留空' }}</span></strong></label>
          <div class="key-field">
            <input id="ai-key" v-model="draft.apiKey" :type="showKey ? 'text' : 'password'" aria-label="API 密钥" spellcheck="false"
              autocomplete="off" :placeholder="requiredKey ? '填入密钥后自动获取模型' : '本机免密服务可留空'" @input="onKey" />
            <button type="button" class="icon" :aria-label="showKey ? '隐藏密钥' : '显示密钥'" @click="showKey = !showKey">
              <EyeOff v-if="showKey" :size="16" /><Eye v-else :size="16" />
            </button>
          </div>
        </div>
        <div class="field">
          <strong>模型名称 <span>Model</span></strong>
          <AiModelPicker v-model="draft.model" :models="models" :loading="loading" @refresh="loadModels" @edit="manual = true; resetTest()" />
          <p role="status" :class="{ warn: modelError }">{{ loading ? '正在获取模型列表…' : modelError ||
            (models.length ? '已获取 ' + models.length + ' 个模型，可选择或手动输入。' : '支持手动输入。获取模型时只向上方接口发送密钥。') }}</p>
        </div>
        <div class="privacy">
          <div class="toggles">
            <label><input v-model="draft.remember" type="checkbox" />在此设备记住密钥</label>
            <label><input v-model="draft.stream" type="checkbox" @change="resetTest" />流式回复</label>
          </div>
          <p>{{ draft.remember ? '密钥将明文保存在此浏览器，同站点脚本可读取。请只在个人设备上使用。' :
            '密钥仅保留在当前标签页。地址、模型和偏好保存在此浏览器。' }}</p>
          <p>测试连接只发送测试消息。对话内容和引用的图表直接发往所选服务。</p>
        </div>
        <p v-if="error" role="alert" class="warn">{{ error }}</p>
        <p v-else-if="connected" class="success" role="status"><CheckCircle2 :size="14" />连接成功，模型已回复。</p>
      </div>
      <footer v-if="removing">
        <strong>清除本地配置和本次对话？</strong>
        <button type="button" @click="removing = false">取消</button>
        <button type="button" class="remove" @click="save(true)">确认清除</button>
      </footer>
      <footer v-else>
        <button v-if="settings" type="button" class="clear" @click="resetTest(); removing = true"><Trash2 :size="14" />清除配置</button>
        <button type="button" :disabled="loading" @click="testing ? resetTest() : testConnection()">
          <LoaderCircle v-if="testing" class="spinning" :size="14" />{{ testing ? '停止测试' : '测试连接' }}
        </button>
        <button type="submit" class="primary" :disabled="testing || loading && !draft.model">保存设置</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.ai-settings { width: min(512px, 94vw); padding: 0; max-height: calc(100dvh - 36px); overflow: auto; font-size: 13px; }
header, footer, button, .toggles, .toggles label, .success { display: flex; align-items: center; gap: 8px; }
header { padding: 21px 24px 17px; gap: 12px; border-bottom: 1px solid var(--border); }
header .panel-icon { width: 40px; height: 40px; border-radius: 11px; }
header button { margin-left: auto; }
h2 { margin: 0 0 3px; font-size: 17px; }
p { margin: 0; font-size: 12px; color: var(--text-faint); line-height: 1.6; }
.fields { display: grid; gap: 15px; padding: 18px 24px; }
.field { display: grid; gap: 7px; min-width: 0; }
strong { font-size: 13px; font-weight: 600; }
strong span { font-weight: 400; margin-left: 3px; font-size: 12px; color: var(--text-faint); }
button { justify-content: center; padding: 0 13px; border: 1px solid var(--border-strong); background: white; border-radius: 8px; height: 35px; color: var(--text-secondary); font-weight: 550; font-size: 12.5px; cursor: pointer; }
button:hover:enabled { background: var(--surface-hover); }
button:disabled { cursor: wait; opacity: .65; }
.providers { display: flex; gap: 3px; padding: 4px; background: var(--surface-hover); border-radius: 10px; }
.providers button { padding: 0 6px; height: 31px; flex: auto; font-size: 12px; border: none; background: transparent; }
.providers button:hover:enabled { color: var(--primary-strong); }
.providers button[aria-pressed=true]:enabled { color: var(--primary-strong); background: white; box-shadow: 0 1px 4px #26305919; }
.field input { width: 100%; height: 38px; padding: 0 11px; border-radius: 8px; border: 1px solid var(--border-strong); color: var(--text-primary); font: 13px var(--font-sans); }
.key-field { position: relative; }
.key-field input { padding-right: 40px; }
button.icon { height: 30px; width: 30px; padding: 0; border: 0; background: transparent; }
.key-field button { position: absolute; right: 5px; top: 4px; }
.privacy { padding: 12px; border-radius: 9px; background: var(--surface-soft); }
.privacy p { font-size: 11.5px; }
.toggles { gap: 25px; margin-bottom: 6px; }
.toggles label { color: var(--text-secondary); cursor: pointer; font-weight: 500; font-size: 12.5px; }
.toggles input { width: 14px; height: 14px; margin: 0; accent-color: var(--primary-strong); }
.success { color: #047655; }
.warn { color: #b62942; }
footer { justify-content: flex-end; padding: 15px 24px; border-top: 1px solid var(--border); }
footer .primary { border-color: transparent; background: var(--primary-strong); color: white; }
footer .primary:hover:enabled { background: #413fc5; }
footer .clear, footer strong { margin-right: auto; }
footer .clear { padding: 0 4px; color: var(--text-faint); border: none; }
footer .clear:hover:enabled, footer button.remove { color: #b72243; background: #fff1f5; }
</style>
