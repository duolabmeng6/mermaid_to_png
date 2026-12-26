<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Check, Globe, LoaderCircle, Sparkles, X } from '@lucide/vue'
import { useAiGeneration } from '../composables/useAiGeneration'
import { renderMermaidDiagram } from '../composables/useMermaidRenderer'
import { chatCompletion } from '../utils/aiConnection'
import { selectionMessages, branchSelection, applySelectionReply } from '../utils/aiSelection'
import { flowchartStructure } from '../utils/editFlowchartNode'
import { pairedFlows } from '../utils/flowChanges'
import FlowComparison from './FlowComparison.vue'

const props = defineProps<{
  ids: string[]
  apply: (source: string, result: string, message: string) => Promise<boolean>
}>()
defineEmits<{ close: [] }>()
const { request, pending, stop, ready, host, target, error, configure } = useAiGeneration()
const dialog = ref<HTMLDialogElement>()
const prompt = ref('')
const expanded = ref(false)
const applied = ref(false)
const proposal = ref('')
const { source, version, settings } = target.value
const stale = computed(() => version !== target.value.version)
const graph = flowchartStructure(source)
const branch = branchSelection(source, props.ids)
const ids = computed(() => expanded.value ? branch : props.ids)
const pairs = computed(() => pairedFlows(source, proposal.value))
const payload = computed(() => {
  try { return { messages: selectionMessages(source, ids.value, prompt.value) } }
  catch (e) { return { error: (e as Error).message } }
})
const ideas = [
  ['补充异常', '补充遗漏的异常分支和重试路径，保持原来的正常出口。'],
  ['拆分步骤', '把选中的操作拆成清晰的具体步骤，保留原有出口。'],
  ['精简流程', '合并重复的中间步骤，保留所有必要的业务判断及出口。'],
  ['优化文字', '只修改选中节点的文案，使用简洁清晰的动宾短语。'],
  ['自动配色', '只调整选区配色。使用柔和的背景、醒目的边框和深色文字，按步骤含义区分颜色。'],
]

function generate() {
  const messages = payload.value.messages
  if (!messages || stale.value || !prompt.value.trim()) return
  void request(async (service, signal) => {
    const reply = await chatCompletion(service, messages, signal)
    signal.throwIfAborted()
    const next = applySelectionReply(source, ids.value, reply)
    try { await renderMermaidDiagram(next, settings.theme, settings.layout, settings.nodeSizing, { signal }) }
    catch { throw new Error('修改后无法渲染，请换个说法重试。原稿已保留。') }
    signal.throwIfAborted()
    proposal.value = next
  })
}
async function accept() {
  if (!proposal.value || applied.value || stale.value) return
  applied.value = true
  if (await props.apply(source, proposal.value, '已修改选中内容，可撤销')) dialog.value?.close()
  else {
    applied.value = false
    error.value = '无法安全应用修改，请重新选择节点后再试。'
  }
}
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" aria-label="AI 修改选中内容" :class="{ comparing: proposal }" @close="stop(); $emit('close')" @keydown.stop>
    <header>
      <Sparkles :size="19" /><h2>AI 修改选中内容</h2>
      <button type="button" class="button close" aria-label="关闭选区修改" @click="dialog?.close()"><X :size="18" /></button>
    </header>
    <main>
      <template v-if="!proposal">
        <div class="scope">
          <strong>修改范围 · {{ ids.length }} 个节点</strong>
          <label v-if="branch.length > ids.length || expanded">
            <input v-model="expanded" type="checkbox" :disabled="pending">包含后续分支（共 {{ branch.length }} 个）
          </label>
        </div>
        <div class="chips"><span v-for="id in ids" :key="id">{{ graph.labels.get(id) || id }}</span></div>
        <textarea v-model="prompt" :disabled="pending" aria-label="选区修改要求" autofocus maxlength="4000"
          placeholder="例如，在这里加财务复核，超过一万元再请老板审批。" @keydown.ctrl.enter.prevent="generate" @keydown.meta.enter.prevent="generate" />
        <div class="ideas">
          <button v-for="[name, text] in ideas" :key="name" type="button" :disabled="pending" @click="prompt = text">{{ name }}</button>
        </div>
        <details v-if="ready">
          <summary><Globe :size="14" />发送至 {{ host }} · {{ ready.model }} · 查看发送内容</summary>
          <pre>{{ JSON.stringify(payload.messages, null, 2) }}</pre>
        </details>
        <p>{{ ready ? '只发送要求、选区文字和连线条件。外部节点使用临时编号，备注、链接和聊天记录不发送。' : '先在系统设置中连接模型。配置完成后可回到这里继续。' }}</p>
      </template>
      <template v-else>
        <FlowComparison :pairs="pairs" :settings="settings" after-title="应用后" />
        <p>请核对节点和分支。确认后只更新当前图，所有修改可以一次撤销。</p>
      </template>
      <p v-if="stale || payload.error || error" role="alert">{{ stale ? '原稿已变化，请关闭后重新选择节点。' : payload.error || error }}</p>
    </main>
    <footer>
      <button type="button" class="button button--secondary" :disabled="applied"
        @click="proposal ? proposal = '' : dialog?.close()">{{ proposal ? '修改要求' : '取消' }}</button>
      <button v-if="proposal" type="button" class="button button--primary" :disabled="applied || stale" @click="accept">
        <Check :size="16" />应用选区修改
      </button>
      <button v-else-if="pending" type="button" class="button button--secondary" @click="stop"><LoaderCircle :size="15" class="spinning"/>停止生成</button>
      <button v-else-if="ready" type="button" class="button button--primary" :disabled="stale || !!payload.error || !prompt.trim()" @click="generate">
        <Sparkles :size="15" />生成修改预览
      </button>
      <button v-else type="button" class="button button--primary" @click="configure">配置 AI 助手</button>
    </footer>
  </dialog>
</template>

<style scoped>
dialog { width: min(610px, 92vw); max-height: 92dvh; padding: 0; border: var(--line); border-radius: 17px; background: white;
  color: var(--text-primary); box-shadow: 0 20px 68px #17254c35; font: 14px/1.6 var(--font-sans); }
dialog[open] { display: flex; flex-direction: column; }
.comparing { width: min(1150px, 94vw); }
header, footer, .scope, label, .ideas, .chips { display: flex; align-items: center; gap: 8px; }
header, footer { padding: 14px 21px; }
header { border-bottom: var(--line); color: var(--primary-strong); }
h2 { font-size: 17px; color: var(--text-primary); margin: 0; }
.close { margin-left: auto; color: var(--text-secondary); background: transparent; }
.close:hover { background: var(--surface-hover); }
main { padding: 18px 22px; overflow: auto; }
.scope { justify-content: space-between; }
label, .ideas button { cursor: pointer; color: var(--text-secondary); font-size: 13px; }
input { accent-color: var(--primary-strong); }
.chips, .ideas { flex-wrap: wrap; gap: 6px; }
.chips { max-height: 100px; overflow: auto; margin: 10px 0 16px; }
.chips span { background: #f0f2ff; color: #4347aa; font-size: 13px; padding: 3px 9px; border-radius: 6px; overflow-wrap: anywhere; }
textarea { display: block; width: 100%; min-height: 110px; resize: vertical; padding: 12px; border: var(--line-strong); border-radius: 12px;
  font: inherit; color: inherit; margin-bottom: 10px; }
textarea:focus { outline: 3px solid #6668ff1c; border-color: #7e80ea; }
.ideas button { background: white; border: var(--line-strong); border-radius: 8px; padding: 4px 9px; }
.ideas button:hover:enabled { background: var(--surface-hover); }
details { color: var(--primary-strong); margin-top: 16px; font-size: 13px; overflow-wrap: anywhere; }
summary { cursor: pointer; }
summary svg { vertical-align: -2px; margin-right: 6px; }
pre { font-size: 12px; padding: 12px; max-height: 180px; overflow: auto; white-space: pre-wrap; color: var(--text-secondary); background: var(--surface-soft); }
p { color: var(--text-muted); font-size: 12px; margin: 8px 0 0; }
[role=alert] { color: #be123c; font-size: 13px; }
.visual { height: min(590px, 92dvh - 205px); }
footer { border-top: var(--line); justify-content: flex-end; }
</style>
