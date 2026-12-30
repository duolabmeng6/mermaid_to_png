<script setup lang="ts">
import { computed, h, inject, type Component, nextTick, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import {
  ArrowUp, ArrowUpRight, ChevronRight, ImagePlus, Globe, LoaderCircle, MessageSquarePlus,
  Network, RefreshCw, Settings2, Sparkles, Square, WandSparkles, Workflow, X,
} from '@lucide/vue'
import { aiToolsKey } from '../composables/useAiGeneration'
import AiProposal from './AiProposal.vue'
import { isDiagramSource } from '../utils/mermaidSourceLines'
import AiPayload from './AiPayload.vue'
import { useAiPrompt } from '../composables/useAiPrompt'
import { withoutPrivateMarkers } from '../utils/aiPrivacy'
import AiReferencePicker from './AiReferencePicker.vue'
import { chatCompletion, needsApiKey, type AiSettings } from '../utils/aiConnection'
import {
  buildChatMessages, MAX_PROMPT, parseDiagramReply, type ApplyDiagram,
  type AssistantTarget, type ChatTurn,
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
  version: number
  fromScratch: boolean
  error: string
  private?: boolean
  valid?: boolean
  repair?: string
}
const panel = ref<HTMLElement>()
const log = ref<HTMLElement>()
const { screenshot } = inject(aiToolsKey)!
const composer = ref<HTMLTextAreaElement>()
const native = Object.hasOwn(HTMLElement.prototype, 'popover')
const prompt = ref('')
const allowEditor = ref(true)
const usePrevious = ref(false)
// Applying an AI proposal does not grant permission to send later manual edits.
const review = ref<'edited' | 'replaced'>()
const referenceChoice = ref<HTMLButtonElement>()
// Remember one renderable diagram independently of the 16 turns shown in the log.
const previous = shallowRef<{ id: number; source: string; version: number }>()
const pending = ref(false)
const partial = ref('')
// The composer needs no Markdown parser. Keep replies readable even offline
// if the first request for the formatter stalls or fails.
const plain = ({ text }: { text: string }) => h('div', { style: { whiteSpace: 'pre-wrap' } }, text)
const AiMarkdown = shallowRef<Component>(plain)
const turns = ref<Turn[]>([])
const attached = computed(() => !!props.target.source && (props.target.markdown || isDiagramSource(props.target.source)))
const checking = computed(() => {
  const last = turns.value.at(-1)
  return !!last?.result?.source && last.valid === undefined
})
const reference = computed(() => {
  if (usePrevious.value && previous.value) return { kind: 'previous', source: previous.value.source } as const
  if (allowEditor.value && attached.value) return { kind: 'editor', source: props.target.source } as const
})
const previewing = ref(false)
const { systemPrompt } = useAiPrompt()
const hasNotes = computed(() => reference.value?.kind === 'editor' && /mermaid-image-studio:(?:flow-note|node-note|fold):/.test(reference.value.source))
const ready = computed(() => !!props.settings?.model && (!!props.settings.apiKey || !needsApiKey(props.settings.base)))
const host = computed(() => props.settings ? new URL(props.settings.base).host : '')
const examples = computed(() => [
  ...(attached.value && allowEditor.value ? [
    { icon: WandSparkles, label: '完善当前图', text: isMindmapSource(props.target.source)
      ? '完善这张脑图，为每个主分支补充具体内容。' : '检查流程逻辑，补上遗漏的步骤和异常分支。' },
  ] : [{ icon: WandSparkles, label: '绘制时序图', text: '用时序图展示登录时客户端与服务端的交互。' }]),
  { icon: Workflow, label: '生成流程图', text: '画一张订单退款流程图，包含审核和驳回。' },
  { icon: Network, label: '梳理思维导图', text: '用思维导图规划周末露营的装备、餐食和行程。' },
])

let generation: AbortController | undefined
let sequence = 0
const contextStart = ref(0)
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
  if (index !== 0) chooseReference('none')
}
function chooseReference(kind: 'editor' | 'previous' | 'none') {
  if (review.value === 'replaced' && kind !== 'previous') reset(false)
  review.value = undefined
  if (kind === 'none') {
    // An explicit opt-out also excludes earlier replies that may quote the editor.
    contextStart.value = sequence
    previous.value = undefined
  }
  if (kind !== 'previous') allowEditor.value = kind === 'editor'
  usePrevious.value = kind === 'previous'
  composer.value?.focus()
}
function rendered(turn: Turn, valid: boolean) {
  scrollEnd()
  // A theme change can re-render every card. Only promote a new, successful result once.
  if (turn.valid !== undefined || turn.id <= contextStart.value || !turn.result) return
  turn.valid = valid
  if (!valid || turn.private) return
  const { source } = turn.result
  previous.value = { id: turn.id, source, version: turn.version }
  const editedWhileWaiting = props.target.version !== turn.version && props.target.source !== source
  usePrevious.value = !(allowEditor.value && attached.value && editedWhileWaiting)
}
function reset(clearDraft = true) {
  generation?.abort()
  review.value = undefined
  previewing.value = false
  generation = undefined
  partial.value = ''
  turns.value = []
  pending.value = false
  previous.value = undefined
  usePrevious.value = false
  contextStart.value = 0
  if (clearDraft) prompt.value = ''
}
function cancel() { generation?.abort() }
watch(pending, value => emit('pending', value))
// Only parked sessions live in this map. The active conversation is in the
// refs above, so clearing it cannot be undone by switching away and back.
const parked = new Map<string, {
  source: string; version: number; turns: Turn[]; prompt: string; allowEditor: boolean
  review: typeof review.value
  previous: typeof previous.value; usePrevious: boolean; contextStart: number
}>()
function sessionKey(target: AssistantTarget) {
  return JSON.stringify([target.documentId, target.index, target.markdown ? target.title : null])
}
watch(() => props.target, (next, old) => {
  const key = sessionKey(next)
  const prior = sessionKey(old)
  if (key === prior) {
    if (next.source === old.source || !turns.value.length) return
    previewing.value = false
    if (!next.source || (next.replacement !== old.replacement && !next.source.startsWith(old.source))) {
      review.value = 'replaced'
    } else if (review.value === 'replaced') {
      // An empty document may be followed immediately by a new paste.
      return
    } else if (next.source === previous.value?.source) {
      review.value = undefined
    } else if (allowEditor.value && attached.value) {
      usePrevious.value = false
    } else if (previous.value && attached.value) {
      review.value = 'edited'
    }
    return
  }
  const session = parked.get(key)
  parked.delete(key)
  if (turns.value.length || prompt.value) {
    if (pending.value && turns.value.length) turns.value.at(-1)!.error = '切换图表，已停止生成。'
    parked.set(prior, {
      source: old.source, version: old.version, turns: turns.value, prompt: prompt.value,
      previous: previous.value, allowEditor: allowEditor.value, usePrevious: usePrevious.value,
      contextStart: contextStart.value, review: review.value,
    })
    if (parked.size > 7) parked.delete(parked.keys().next().value!)
  }
  reset()
  allowEditor.value = true
  // A block with the same index may have been replaced or moved whilst away.
  if (session && session.source === next.source) {
    turns.value = session.turns
    prompt.value = session.prompt
    previous.value = session.previous
    allowEditor.value = session.allowEditor
    usePrevious.value = session.usePrevious
    contextStart.value = session.contextStart
    review.value = session.review
    for (const turn of turns.value) if (turn.version === session.version) turn.version = next.version
    if (previous.value?.version === session.version) previous.value.version = next.version
  }
  scrollEnd(true)
})
watch(() => props.settings, (value, oldSettings) => {
  if (!value || value.base !== oldSettings?.base || value.apiKey !== oldSettings?.apiKey) {
    parked.clear()
    reset(!value || !!oldSettings)
  }
})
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

// Applying removes the action button. Keep typing in the same chat unless a
// save dialog or the user has already put focus somewhere else.
const applyProposal: ApplyDiagram = async (...args) => {
  const saved = await props.apply(...args)
  await nextTick()
  if (saved && props.visible && document.activeElement === document.body && !document.querySelector('dialog[open]'))
    composer.value?.focus({ preventScroll: true })
  return saved
}

const history = computed(() => turns.value.filter(turn => turn.id > contextStart.value && turn.valid !== false && !turn.private))
const repairPrompt = '上一版图表未通过 Mermaid 语法或安全检查。请移除外部资源和自定义配置，避免用小写 end 作为节点 ID 或样式类名。修正语法，保留已有配色并重新输出完整图表。'
async function send(text = prompt.value, options: { retry?: boolean; repair?: string; notes?: boolean } = {}) {
  const question = text.trim()
  if (!question || pending.value || checking.value) return
  if (review.value) {
    if (!prompt.value) prompt.value = question
    referenceChoice.value?.focus()
    return
  }
  const settings = props.settings
  if (!settings || !ready.value) {
    if (text !== prompt.value) fill(question)
    emit('settings')
    return
  }
  const retry = options.retry && turns.value.pop()
  const repair = retry && retry.id > contextStart.value ? retry.repair : options.repair
  const prior = history.value
  const base = reference.value
  const detached = base?.kind === 'previous' && base.source !== props.target.source
  const turn = reactive<Turn>({
    id: ++sequence, private: options.notes, prompt: question, version: props.target.version, repair, error: '',
    fromScratch: !base || (detached && (!allowEditor.value || previous.value?.version !== props.target.version)),
  })
  turns.value.push(turn)
  if (turns.value.length > 16) turns.value.shift()
  if (text === prompt.value) prompt.value = ''
  const controller = new AbortController()
  generation = controller
  let frame = 0
  let streamed = ''
  pending.value = true
  scrollEnd(true)
  try {
    const messages = buildChatMessages(question, turn.repair ? { kind: 'repair', source: turn.repair } : base,
      prior, options.notes, systemPrompt.value)
    if (AiMarkdown.value === plain) import('./AiMarkdown.vue').then(({ default: render }) => {
      AiMarkdown.value = render
      scrollEnd()
    }, () => {})
    const answer = await chatCompletion(settings, messages, controller.signal, value => {
      // Coalesce incoming chunks before formatting the accumulated Markdown.
      streamed = value
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (generation !== controller || controller.signal.aborted) return
        partial.value = streamed
        scrollEnd()
      })
    })
    if (generation !== controller) return
    turn.result = parseDiagramReply(answer)
    turn.result.source = withoutPrivateMarkers(turn.result.source)
  } catch (e) {
    if (generation !== controller) return
    turn.error = controller.signal.aborted ? '已停止生成。' : (e as Error).message
  } finally {
    cancelAnimationFrame(frame)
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
      <button type="button" class="icon new-chat" aria-label="清空对话" title="清空本图对话并重新开始" :disabled="!turns.length && !prompt"
        @click="reset(); composer?.focus()"><MessageSquarePlus :size="16" />清空对话</button>
      <button type="button" class="icon" aria-label="收起助手" title="收起助手（Esc）" @click="emit('close')"><X :size="18" /></button>
    </header>

    <div ref="log" class="chat-log" role="log" aria-label="本次对话" @scroll="scrollChanged">
      <div v-if="!turns.length" class="welcome">
        <div class="welcome-art" aria-hidden="true"><Sparkles :size="25" :stroke-width="1.8" /></div>
        <h3>想画一张什么图？</h3>
        <p>描述需求，先预览效果，再决定是否应用。</p>
        <button v-for="(item, i) in examples" :key="i" class="example" type="button"
          :class="{ picked: prompt === item.text }" title="填入输入框，确认后发送" :aria-label="item.label" @click="chooseExample(i)">
          <span class="example-icon"><component :is="item.icon" :size="17" /></span>
          <span><strong>{{ item.label }}</strong><small>{{ item.text }}</small></span>
          <span v-if="prompt === item.text" role="status">已填入</span>
          <ArrowUpRight v-else :size="15" />
        </button>
      </div>
      <article v-for="(turn, i) in turns" :key="turn.id">
        <p class="question">{{ turn.prompt }}</p>
        <div class="reply-label"><Sparkles :size="14" />AI 助手</div>
        <template v-if="turn.error">
          <p class="request-error" role="alert">{{ turn.error }}</p>
          <div v-if="i === turns.length - 1" class="error-actions">
            <button type="button" @click="send(turn.prompt, { retry: true })"><RefreshCw :size="13" />重试</button>
            <button type="button" @click="fill(turn.prompt)">编辑问题</button>
            <button type="button" @click="emit('settings')">检查设置</button>
          </div>
        </template>
        <template v-else-if="turn.result">
          <AiMarkdown v-if="turn.result.text" class="answer" :text="turn.result.text" />
          <AiProposal v-if="turn.result.source" :source="turn.result.source" :version="turn.version" :target="target"
            :replace="attached" :from-scratch="turn.fromScratch" :apply="applyProposal" :busy="busy || pending || checking"
            :latest="i === turns.length - 1 && turn.id > contextStart && !turn.private"
            :older="turn.id <= contextStart || turn.id < (previous?.id ?? 0)"
            @rendered="rendered(turn, $event)" @repair="send(repairPrompt, { repair: turn.result.source })" />
        </template>
        <AiMarkdown v-else-if="partial" class="partial" aria-live="off" :text="partial" />
        <p v-else class="waiting"><LoaderCircle :size="14" class="spinning" />正在生成…</p>
      </article>
    </div>

    <div class="composer-wrap">
      <div v-if="review" class="reference-check" role="group" aria-label="选择本轮底稿">
        <p role="status">{{ review === 'replaced' ? '文档内容已替换，是否另开对话？' : '当前图有手动修改，这次基于哪一版？' }}</p>
        <button type="button" ref="referenceChoice" :disabled="pending || checking" @click="chooseReference(attached ? 'editor' : 'none')">
          {{ review === 'replaced' ? (attached ? '用当前图开新对话' : '开启新对话') : '用当前图' }}
        </button>
        <button v-if="previous" type="button" :disabled="pending || checking" @click="chooseReference('previous')">继续 AI 上一版</button>
      </div>
      <div class="composer">
        <textarea ref="composer" v-model="prompt" aria-label="向 AI 助手提问" rows="2" :maxlength="MAX_PROMPT"
          :placeholder="reference?.kind === 'previous' ? '想在上一版中改些什么？' : '描述要生成的图，或说说想怎么修改…'" @focus="scrollEnd()" />
        <div class="controls">
          <span v-if="review" class="blank-hint">请先选择底稿</span>
          <AiReferencePicker v-else-if="attached || previous" :selected="reference?.kind ?? 'none'"
            :editor="attached" :index="target.count > 1 ? target.index + 1 : 0" :previous="!!previous"
            :disabled="pending || checking" @select="chooseReference" />
          <span v-else class="blank-hint">从描述生成</span>
          <button type="button" class="capture" aria-label="截图识别" title="截图识别 · 也可以直接粘贴图片"
            :disabled="pending || checking" @click="screenshot()"><ImagePlus :size="16" />截图识别</button>
          <span class="key-hint">{{ prompt.length > MAX_PROMPT - 300 ? prompt.length + ' / ' + MAX_PROMPT : 'Shift + Enter 换行' }}</span>
          <button v-if="pending" type="button" class="send" aria-label="停止生成" title="停止生成" @click="cancel"><Square :size="13" fill="currentColor" /></button>
          <button v-else type="button" class="send" aria-label="发送消息" :title="checking ? '正在检查图表…' : '发送（Enter）'" :disabled="!!review || checking || !prompt.trim()" @click="send()"><ArrowUp :size="18" :stroke-width="2.5" /></button>
        </div>
      </div>
      <button v-if="ready" type="button" class="privacy" :title="settings?.base" aria-label="预览发送内容"
        :disabled="!!review || pending || checking" @click="previewing = true">
        <Globe :size="12" /><span>{{ host }}</span> · {{ hasNotes ? '默认排除节点资料 · ' : '' }}预览发送内容<ChevronRight :size="12" />
      </button>
      <button v-else class="setup" type="button" @click="emit('settings')">选择模型服务并填写 API Key<ChevronRight :size="13" /></button>
    </div>
    <AiPayload v-if="previewing && visible && ready" :host="host" :model="settings!.model" :reference="reference"
      :history="history" :prompt="prompt" :system-prompt="systemPrompt" @close="previewing = false"
      @send="notes => { previewing = false; send(prompt, { notes }) }" />
  </section>
</template>

<style scoped>
.ai-chat {
  position: fixed; inset: auto auto 62px 20px; z-index: 80; padding: 0; margin: 0;
  width: min(414px, 100vw - 40px); height: min(652px, 100dvh - 142px);
  border: 1px solid #d5daec; border-radius: 18px; background: white; color: var(--text-primary);
  box-shadow: 0 18px 54px #1d284725, 0 4px 12px #1b20500e;
  overflow: hidden; font-size: 13px; white-space: normal;
}
.ai-chat:not([hidden]) { display: flex; flex-direction: column; }
header, button, .controls, .reply-label, .waiting, .privacy, .error-actions { display: flex; align-items: center; gap: 6px; }
header { min-height: 54px; padding: 0 12px 0 18px; border-bottom: var(--line); gap: 4px; }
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
.example { justify-content: flex-start; width: 100%; padding: 9px 12px; text-align: left; gap: 11px; margin-top: 8px; border-radius: 11px; border: var(--line); background: white; }
.example:hover:enabled { background: #fafaff; border-color: #c5c5fa; }
.example.picked:enabled { background: #f2f2ff; border-color: #8884ed; }
.example [role="status"] { flex: none; color: #514ce4; font-size: 12px; }
.example-icon { display: grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 9px; background: #eeecff; color: #6455d5; }
.example:nth-of-type(2) .example-icon { background: #e6f3ff; color: #2274b2; }
.example:nth-of-type(3) .example-icon { background: #e1f7f1; color: #08755e; }
.example > span + span { flex: 1; min-width: 0; }
.example > svg { color: var(--text-faint); }
.example strong { font-weight: 600; font-size: 13px; }
.example small { display: block; font-size: 11.5px; color: var(--text-faint); margin-top: 3px; }
article { padding: 16px 16px 5px; line-height: 1.65; overflow-wrap: anywhere; }
.question { white-space: pre-wrap; width: fit-content; max-width: 88%; margin-left: auto; border-radius: 13px 13px 3px 13px; padding: 9px 13px; background: #eeefff; color: #292d65; }
.reply-label { font-size: 12px; font-weight: 600; color: var(--primary-strong); margin: 14px 0 5px; }
.waiting { color: var(--text-muted); font-size: 12.5px; }
.request-error { color: #ac233c; }
.error-actions button { color: var(--primary-strong); padding: 5px 7px; margin-top: 6px; }
header button.new-chat { flex: none; gap: 4px; width: auto; padding: 0 7px; font-size: 12px; }
.composer-wrap { padding: 12px 14px 10px; }
.reference-check { display: flex; flex-wrap: wrap; gap: 8px; padding: 12px; margin-bottom: 10px; background: #f1f3ff; border-radius: 12px; }
.reference-check p { width: 100%; font-weight: 600; }
.reference-check button { padding: 6px 10px; background: white; border: 1px solid #d6dcf4; border-radius: 8px; color: #424e70; }
.reference-check button:first-of-type { color: white; background: var(--primary-strong); border-color: transparent; }
.composer { padding: 12px 11px 9px; border: var(--line-strong); border-radius: 13px; }
.composer:focus-within { border-color: #9596f5; box-shadow: 0 0 0 3px #6061ed10; }
textarea {
  display: block; width: 100%; min-height: 46px; max-height: min(110px, 22dvh); font: 13.5px/1.6 var(--font-sans);
  color: var(--text-primary); outline: none; resize: none; padding: 0 2px; border: 0; field-sizing: content;
}
textarea::placeholder { color: #79829b; }
.controls { margin-top: 8px; }
.controls .capture { display: flex; gap: 4px; width: auto; padding: 0 6px; font-size: 12px; white-space: nowrap; }
.key-hint, .blank-hint { font-size: 11px; color: var(--text-faint); white-space: nowrap; }
.key-hint { margin-left: auto; margin-right: 3px; }
.send { flex: none; width: 30px; height: 30px; color: white; background: var(--primary-strong); border-radius: 9px; }
.send:hover:enabled { color: white; background: #413fc5; }
.privacy, .setup { max-width: 100%; justify-content: center; margin: 9px auto 0; font-size: 11.5px; min-height: 18px; gap: 4px; color: var(--text-faint); white-space: nowrap; }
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
