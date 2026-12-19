<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import {
  ArrowUp, ArrowUpRight, Check, ChevronRight, FileCode2, Globe, LoaderCircle, MessageSquarePlus,
  Network, RefreshCw, Settings2, Sparkles, Square, WandSparkles, Workflow, X,
} from '@lucide/vue'
import AiProposal from './AiProposal.vue'
import { chatCompletion, needsApiKey, type AiSettings } from '../utils/aiConnection'
import {
  buildChatMessages, isDiagramSource, MAX_PROMPT, parseDiagramReply, type ApplyDiagram,
  type AssistantTarget, type ChatTurn, type DiagramReply,
} from '../utils/aiDiagram'
import { isComposingKey } from '../utils/editorInteraction'
import { isMindmapSource } from '../utils/editMindmapNode'

const props = defineProps<{
  target: AssistantTarget
  settings: AiSettings | null
  visible: boolean
  apply: ApplyDiagram
  busy: boolean
}>()
const emit = defineEmits<{ close: []; settings: []; pending: [value: boolean] }>()
interface Turn extends ChatTurn {
  id: number
  result: DiagramReply
  version: number
  fromScratch: boolean
  error: string
}
const panel = ref<HTMLElement>()
const log = ref<HTMLElement>()
const composer = ref<HTMLTextAreaElement>()
const native = Object.hasOwn(HTMLElement.prototype, 'popover')
const prompt = ref('')
const include = ref(true)
const pending = ref(false)
const partial = ref('')
const turns = ref<Turn[]>([])
const attached = computed(() => !!props.target.source && (props.target.markdown || isDiagramSource(props.target.source)))
const ready = computed(() => !!props.settings?.model && (!!props.settings.apiKey || !needsApiKey(props.settings.base)))
const host = computed(() => props.settings ? new URL(props.settings.base).host : '')
const examples = computed(() => [
  ...(attached.value && include.value ? [
    { icon: WandSparkles, label: '完善当前图', text: isMindmapSource(props.target.source)
      ? '完善这张脑图，为每个主分支补充具体内容。' : '检查流程逻辑，补上遗漏的步骤和异常分支。' },
  ] : [{ icon: WandSparkles, label: '绘制时序图', text: '用时序图展示登录时客户端与服务端的交互。' }]),
  { icon: Workflow, label: '生成流程图', text: '画一张订单退款流程图，包含审核和驳回。' },
  { icon: Network, label: '梳理思维导图', text: '用思维导图规划周末露营的装备、餐食和行程。' },
])

let generation: AbortController | undefined
let sequence = 0
let contextStart = 0
let follow = true
function scrollEnd(force = false) {
  if (force) follow = true
  nextTick(() => {
    const element = log.value
    if (element && follow) element.scrollTop = element.scrollHeight
  })
}
function scrollChanged() {
  const element = log.value!
  follow = element.scrollHeight - element.scrollTop - element.clientHeight < 36
}
function fill(text: string) {
  prompt.value = text
  nextTick(() => composer.value?.focus())
}
function chooseExample(index: number) {
  fill(examples.value[index].text)
  if (index !== 0) include.value = false
}
function reset(clearDraft = true) {
  generation?.abort()
  generation = undefined
  partial.value = ''
  turns.value = []
  pending.value = false
  contextStart = 0
  if (clearDraft) prompt.value = ''
}
function cancel() { generation?.abort() }
watch(pending, value => emit('pending', value))
watch([() => props.target.documentId, () => props.target.index], () => {
  reset()
  include.value = true
})
watch(() => props.settings, (value, previous) => {
  if (!value || value.base !== previous?.base || value.apiKey !== previous?.apiKey) reset(!value)
})
// A change of context starts a new API history. In particular, unchecking the
// attachment must not replay a previous reply containing the diagram.
watch([include, attached], () => { contextStart = sequence })
watch([panel, () => props.visible], ([element, visible]) => {
  if (!element) return
  if (native) {
    if (visible) element.showPopover()
    else element.hidePopover()
  }
  if (visible) {
    composer.value?.focus({ preventScroll: true })
    scrollEnd(true)
  }
}, { flush: 'post' })
onBeforeUnmount(cancel)

async function send(text = prompt.value, retry = false) {
  const question = text.trim()
  if (!question || pending.value) return
  const settings = props.settings
  if (!settings || !ready.value) {
    if (text !== prompt.value) fill(question)
    emit('settings')
    return
  }
  if (retry) turns.value.pop()
  const history = turns.value.filter(turn => turn.id > contextStart && !turn.error)
  const turn = reactive<Turn>({
    id: ++sequence, prompt: question, reply: '', version: props.target.version,
    result: { text: '', source: '' }, fromScratch: !include.value, error: '',
  })
  turns.value.push(turn)
  if (turns.value.length > 16) turns.value.shift()
  if (text === prompt.value) prompt.value = ''
  const controller = new AbortController()
  generation = controller
  pending.value = true
  scrollEnd(true)
  try {
    const diagram = include.value && attached.value ? props.target.source : ''
    const messages = buildChatMessages(question, diagram, history)
    const answer = await chatCompletion(settings, messages, controller.signal, value => {
      if (generation !== controller || controller.signal.aborted) return
      partial.value = value
      scrollEnd()
    })
    if (generation !== controller) return
    turn.reply = answer
    turn.result = parseDiagramReply(answer)
  } catch (e) {
    if (generation !== controller) return
    turn.error = controller.signal.aborted ? '已停止生成。' : (e as Error).message
  } finally {
    if (generation === controller) {
      partial.value = ''
      pending.value = false
      generation = undefined
      scrollEnd()
    }
  }
}
function handleKey(event: KeyboardEvent) {
  if (isComposingKey(event) || (event.target instanceof Element && event.target.closest('dialog'))) return
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  } else if (event.target === composer.value && event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    if (!event.repeat) void send()
  }
}
</script>

<template>
  <section id="ai-chat" ref="panel" class="ai-chat" role="dialog" aria-label="AI 助手"
    :popover="native ? 'manual' : undefined" :hidden="!visible" @keydown.stop="handleKey">
    <header>
      <Sparkles class="sparkle" :size="19" aria-hidden="true" />
      <h2>AI 助手</h2>
      <button type="button" class="model" aria-label="助手设置" :title="ready ? settings?.model + ' · ' + host : '配置模型服务'" @click="emit('settings')">
        <span>{{ ready ? settings?.model : '配置模型' }}</span><Settings2 :size="14" />
      </button>
      <button type="button" class="icon new-chat" aria-label="新对话" title="新对话" :disabled="!turns.length && !prompt"
        @click="reset(); composer?.focus()"><MessageSquarePlus :size="17" /></button>
      <button type="button" class="icon" aria-label="收起助手" title="收起助手（Esc）" @click="emit('close')"><X :size="18" /></button>
    </header>

    <div ref="log" class="chat-log" role="log" aria-label="本次对话" @scroll="scrollChanged">
      <div v-if="!turns.length" class="welcome">
        <div class="welcome-art" aria-hidden="true"><Sparkles :size="25" :stroke-width="1.8" /></div>
        <h3>想画一张什么图？</h3>
        <p>描述需求，先预览效果，再决定是否应用。</p>
        <button v-for="(item, i) in examples" :key="i" class="example" type="button" :aria-label="item.label" @click="chooseExample(i)">
          <span class="example-icon"><component :is="item.icon" :size="17" /></span>
          <span><strong>{{ item.label }}</strong><small>{{ item.text }}</small></span>
          <ArrowUpRight :size="15" />
        </button>
      </div>
      <article v-for="(turn, i) in turns" :key="turn.id">
        <p class="question">{{ turn.prompt }}</p>
        <div class="reply-label"><Sparkles :size="14" />AI 助手</div>
        <template v-if="turn.error">
          <p class="request-error" role="alert">{{ turn.error }}</p>
          <div v-if="i === turns.length - 1" class="error-actions">
            <button type="button" @click="send(turn.prompt, true)"><RefreshCw :size="13" />重试</button>
            <button type="button" @click="fill(turn.prompt)">编辑问题</button>
            <button type="button" @click="emit('settings')">检查设置</button>
          </div>
        </template>
        <template v-else-if="turn.reply">
          <p v-if="turn.result.text" class="answer">{{ turn.result.text }}</p>
          <AiProposal v-if="turn.result.source" :source="turn.result.source" :version="turn.version" :target="target"
            :replace="attached" :from-scratch="turn.fromScratch" :apply="apply" :busy="busy || pending" :latest="i === turns.length - 1 && turn.id > contextStart"
            @rendered="scrollEnd()" @repair="send('上一版图表未通过 Mermaid 语法或安全检查。请移除外部资源和自定义配置，修正语法并重新输出完整图表。')" />
        </template>
        <pre v-else-if="partial" class="partial" aria-live="off">{{ partial }}</pre>
        <p v-else class="waiting"><LoaderCircle :size="14" class="spinning" />正在生成…</p>
      </article>
    </div>

    <div class="composer-wrap">
      <div class="composer">
        <textarea ref="composer" v-model="prompt" aria-label="向 AI 助手提问" rows="2" :maxlength="MAX_PROMPT"
          placeholder="描述要生成的图，或说说想怎么修改…" @focus="scrollEnd()" />
        <div class="controls">
          <button v-if="attached" type="button" class="attachment" :aria-pressed="include" aria-label="引用当前图"
            :title="include ? '本次发送将附上当前图的 Mermaid 源码，点击取消' : '点击附上当前图的 Mermaid 源码'"
            :disabled="pending" @click="include = !include">
            <FileCode2 :size="14" />{{ include ? '引用当前图' : '不引用原图' }}{{ target.count > 1 ? ' · ' + (target.index + 1) : '' }}
            <Check v-if="include" :size="13" />
          </button>
          <span v-else class="blank-hint">从描述生成</span>
          <span class="key-hint">{{ prompt.length > MAX_PROMPT - 300 ? prompt.length + ' / ' + MAX_PROMPT : 'Shift + Enter 换行' }}</span>
          <button v-if="pending" type="button" class="send" aria-label="停止生成" title="停止生成" @click="cancel"><Square :size="13" fill="currentColor" /></button>
          <button v-else type="button" class="send" aria-label="发送消息" title="发送（Enter）" :disabled="!prompt.trim()" @click="send()"><ArrowUp :size="18" :stroke-width="2.5" /></button>
        </div>
      </div>
      <p v-if="ready" class="privacy" :title="settings?.base"><Globe :size="12" />{{ include && attached ? '对话和当前图' : '对话' }}发送至 <span>{{ host }}</span></p>
      <button v-else class="setup" type="button" @click="emit('settings')">首次使用，请在系统设置中配置接口<ChevronRight :size="13" /></button>
    </div>
  </section>
</template>

<style scoped>
.ai-chat {
  position: fixed; inset: auto auto 62px 20px; z-index: 80; padding: 0; margin: 0;
  width: min(414px, 100vw - 40px); height: min(608px, 100dvh - 142px);
  border: 1px solid #d5daec; border-radius: 18px; background: white; color: var(--text-primary);
  box-shadow: 0 18px 54px #1d284725, 0 4px 12px #1b20500e;
  overflow: hidden; font-size: 13px; white-space: normal;
}
.ai-chat:not([hidden]) { display: flex; flex-direction: column; }
@starting-style { .ai-chat:not([hidden]) { opacity: 0; translate: 0 5px; } }
.ai-chat { transition: opacity .16s, translate .16s; }
header, button, .controls, .reply-label, .waiting, .privacy, .error-actions { display: flex; align-items: center; gap: 6px; }
header { min-height: 54px; padding: 0 12px 0 18px; border-bottom: 1px solid var(--border); gap: 4px; }
h2, h3, p, pre { margin: 0; }
.sparkle { color: var(--primary-strong); margin-right: 4px; }
h2 { font-size: 15px; flex: none; }
svg { flex: none; }
button { justify-content: center; border: 0; background: transparent; color: var(--text-secondary); cursor: pointer; padding: 0; border-radius: 8px; font-size: 12px; }
button:disabled { cursor: default; opacity: .5; }
button:hover:enabled { background: var(--surface-hover); color: var(--primary-strong); }
.icon { width: 30px; height: 30px; flex: none; }
.new-chat { margin-left: auto; }
.model { padding: 5px 8px; margin-left: 5px; border-radius: 7px; background: var(--surface-soft); min-width: 0; color: #535c77; }
.model span, .privacy span, .example small { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.chat-log { flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none; overscroll-behavior: contain; scrollbar-width: thin; }
.welcome { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100%; padding: 18px 22px; background: radial-gradient(ellipse at top, #f5f5ff 0, #ffffff00 68%); }
.welcome-art {
  display: grid; place-items: center; width: 46px; height: 46px; color: #5e57da;
  border-radius: 15px; border: 1px solid #dfdfff; background: linear-gradient(145deg,#fff,#eeeeff);
  box-shadow: 0 5px 15px #4c4de119, inset 0 0 0 2px #ffffffa3; rotate: -5deg;
}
h3 { margin-top: 12px; font-size: 18px; letter-spacing: -.3px; }
.welcome p { font-size: 12.5px; color: var(--text-faint); margin: 6px 0 14px; }
.example { justify-content: flex-start; width: 100%; padding: 9px 12px; text-align: left; gap: 11px; margin-top: 8px; border-radius: 11px; border: 1px solid var(--border); background: white; }
.example:hover:enabled { background: #fafaff; border-color: #c5c5fa; }
.example-icon { display: grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 9px; background: #eeecff; color: #6455d5; }
.example:nth-of-type(2) .example-icon { background: #e6f3ff; color: #2274b2; }
.example:nth-of-type(3) .example-icon { background: #e1f7f1; color: #08755e; }
.example > span + span { flex: 1; min-width: 0; }
.example > svg { color: var(--text-faint); }
.example strong { font-weight: 600; font-size: 13px; }
.example small { display: block; font-size: 11.5px; color: var(--text-faint); margin-top: 3px; }
article { padding: 16px 16px 5px; line-height: 1.65; overflow-wrap: anywhere; }
.question, .answer, .partial { white-space: pre-wrap; }
.question { width: fit-content; max-width: 88%; margin-left: auto; border-radius: 13px 13px 3px 13px; padding: 9px 13px; background: #eeefff; color: #292d65; }
.reply-label { font-size: 12px; font-weight: 600; color: var(--primary-strong); margin: 14px 0 5px; }
.answer { color: var(--text-primary); }
.waiting, .partial { color: var(--text-muted); font-size: 12.5px; }
.request-error { color: #ac233c; }
.error-actions button { color: var(--primary-strong); padding: 5px 7px; margin-top: 6px; }
.composer-wrap { padding: 12px 14px 10px; }
.composer { padding: 12px 11px 9px; border: 1px solid var(--border-strong); border-radius: 13px; }
.composer:focus-within { border-color: #9596f5; box-shadow: 0 0 0 3px #6061ed10; }
textarea {
  display: block; width: 100%; min-height: 46px; max-height: min(110px, 22dvh); font: 13.5px/1.6 var(--font-sans);
  color: var(--text-primary); outline: none; resize: none; padding: 0 2px; border: 0; field-sizing: content;
}
textarea::placeholder { color: #79829b; }
.controls { margin-top: 8px; }
.key-hint, .blank-hint { font-size: 11px; color: var(--text-faint); white-space: nowrap; }
.key-hint { margin-left: auto; margin-right: 3px; }
.attachment { font-size: 11.5px; padding: 6px 8px; background: var(--surface-soft); gap: 5px; }
.attachment[aria-pressed=true] { background: #eeefff; color: #4c49cb; }
.send { flex: none; width: 30px; height: 30px; color: white; background: var(--primary-strong); border-radius: 9px; }
.send:hover:enabled { color: white; background: #413fc5; }
.privacy, .setup { justify-content: center; margin: 9px auto 0; font-size: 11.5px; min-height: 18px; gap: 4px; color: var(--text-faint); white-space: nowrap; }
.setup { color: var(--primary-strong); padding-inline: 6px; }
@media (height < 720px) {
  .ai-chat { height: calc(100dvh - 78px); }
  .welcome { padding: 12px; }
  .welcome-art { display: none; }
}
@media (width < 395px) {
  .key-hint { display: none; }
  .send { margin-left: auto; }
}
</style>
