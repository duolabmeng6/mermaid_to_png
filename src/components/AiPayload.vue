<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Eye, ShieldCheck, X } from '@lucide/vue'
import { buildChatMessages, type ChatTurn, type DiagramReference } from '../utils/aiDiagram'
import { DEFAULT_SYSTEM_PROMPT } from '../utils/aiPrompt'
import { referenceData } from '../utils/aiPrivacy'

const props = defineProps<{
  host: string; model: string; systemPrompt: string; prompt: string; reference?: DiagramReference; history: ChatTurn[]
}>()
const emit = defineEmits<{ close: []; send: [includeNotes: boolean] }>()
const dialog = ref<HTMLDialogElement>()
const include = ref(false)
const labels = { system: '绘图规则', user: '我的消息', assistant: '助手回复' }
const preview = computed(() => {
  try {
    const data = props.reference && referenceData(props.reference.source)
    const canInclude = props.reference?.kind === 'editor' && !!data?.notes.length
    const messages = buildChatMessages(props.prompt.trim() || '（还未输入问题）', props.reference,
      props.history, include.value && canInclude, props.systemPrompt)
    return { messages, data, canInclude }
  } catch (error) { return { error: (error as Error).message } }
})
onMounted(() => dialog.value?.showModal())
// Consent is valid for this preview of this graph and endpoint only.
watch([() => props.reference, () => props.host, () => props.model, () => props.systemPrompt], () => { include.value = false })
function confirm() {
  if (!preview.value.messages || !props.prompt.trim()) return
  dialog.value?.close()
  emit('send', include.value && preview.value.canInclude)
}
</script>

<template>
  <dialog ref="dialog" aria-labelledby="payload-title" class="payload" @close="emit('close')">
    <header><Eye :size="17"/><strong id="payload-title">预览发送内容</strong>
      <button type="button" aria-label="关闭发送预览" @click="dialog?.close()"><X :size="18"/></button>
    </header>
    <section>
      <p class="destination">{{ host }} · {{ model }}</p>
      <div v-if="preview.error" role="alert">{{ preview.error }}
        <button v-if="include" type="button" @click="include = false">取消附带资料</button>
      </div>
      <template v-else-if="preview.messages">
        <div class="scope" :class="{ included: include }">
          <p><ShieldCheck :size="16"/>{{ include ? '本次包含节点备注和资料链接' : '不附带工坊保存的节点备注和资料链接' }}</p>
          <label v-if="preview.canInclude"><input type="checkbox" v-model="include">
            仅本次附带节点资料（{{ preview.data?.notes.length }} 个节点）</label>
          <small v-if="preview.data?.expanded">图表将包含已折叠分支的节点。</small>
        </div>
        <p class="hint">问题、普通注释和节点文字会原样发送。请检查下方内容。</p>
        <pre class="outgoing">{{ preview.messages.at(-1)?.content }}</pre>
        <details v-if="preview.messages.length > 2">
          <summary>附带的历史消息 · {{ preview.messages.length - 2 }} 条</summary>
          <div v-for="(m,i) in preview.messages.slice(1,-1)" :key="i"><b>{{ labels[m.role] }}</b><pre>{{ m.content }}</pre></div>
        </details>
        <details>
          <summary>系统绘图规则 · {{ systemPrompt === DEFAULT_SYSTEM_PROMPT ? '默认提示词' : '自定义提示词' }}</summary>
          <pre>{{ preview.messages[0].content }}</pre>
        </details>
      </template>
    </section>
    <footer>
      <button type="button" @click="dialog?.close()">返回编辑</button>
      <button type="button" class="primary" :disabled="!prompt.trim() || !!preview.error" @click="confirm">{{ include ? '附带资料并发送' : '确认发送' }}</button>
    </footer>
  </dialog>
</template>

<style scoped>
.payload { width: min(590px, 90vw); padding: 0; font: 13px/1.6 var(--font-sans); overflow-wrap: anywhere; }
header, footer, .scope p, label { display: flex; gap: 8px; align-items: center; }
header, footer { padding: 14px 20px; }
header { font-size: 16px; border-bottom: 1px solid var(--border); }
header button { border: none; margin-left: auto; display: grid; padding: 4px; }
footer { justify-content: flex-end; border-top: 1px solid var(--border); }
button { background: white; color: var(--text-secondary); font: inherit; font-weight: 600; border: 1px solid var(--border-strong); border-radius: 8px; padding: 7px 14px; cursor: pointer; }
button:hover { background: var(--surface-hover); }
.primary { background: var(--primary-strong); color: white; }
.primary:disabled { opacity: .55; cursor: default; }
section { max-height: min(58vh, 540px); overflow: auto; padding: 16px 20px; }
p, pre { margin: 0; }
.destination { font-weight: 600; }
.scope, pre { border-radius: 9px; padding: 10px 12px; margin-block: 10px; }
.scope { color: #087356; background: #ecfaf4; font-weight: 600; }
.included, [role=alert] { color: #a74a16; background: #fff6e7; }
label, small { margin-top: 5px; font-weight: 500; }
input { margin: 0; accent-color: var(--primary-strong); }
pre { background: var(--surface-soft); font: 12px/1.65 monospace; white-space: pre-wrap; }
.hint, summary { color: var(--text-muted); font-size: 12px; }
summary, label { cursor: pointer; }
details { border-top: 1px solid var(--border); padding: 9px 0; }
summary { font-weight: 600; }
</style>
