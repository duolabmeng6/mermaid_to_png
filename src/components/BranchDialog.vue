<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ArrowRight, GitBranch, Plus, Waypoints } from '@lucide/vue'
import { flowchartStructure } from '../utils/editFlowchartNode'
import { connectionChoices } from '../utils/flowReview'
import { isComposingKey } from '../utils/editorInteraction'
import StudioSelect from './StudioSelect.vue'

const props = defineProps<{
  source: string
  from: string
  nodes: readonly { id: string; label: string }[]
  apply: (condition: string, name: string, target: string | null) => Promise<boolean>
}>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const condition = ref('')
const step = ref('')
const field = ref<HTMLTextAreaElement>()
const linking = ref(false)
const target = ref<string | null>(null)
const busy = ref(false)
const error = ref('')
const graph = computed(() => flowchartStructure(props.source))
const choices = computed(() => connectionChoices(props.from, props.nodes, graph.value))
const end = computed(() => linking.value ? choices.value.find(item => item.value === target.value)?.label : step.value.trim())
const valid = computed(() => condition.value.trim() && end.value && !busy.value)
const repeated = computed(() => condition.value.trim() && graph.value.edges.some(edge =>
  edge.from === props.from && edge.label.trim() === condition.value.trim()))
onMounted(() => dialog.value?.showModal())
watch(() => props.source, () => dialog.value?.close())
async function submit() {
  if (!valid.value) return
  busy.value = true
  try {
    if (await props.apply(condition.value.trim(), step.value.trim(), linking.value ? target.value : null)) {
      dialog.value?.close()
    } else error.value = '未能添加分支，原图已保留。请检查条件和目标步骤。'
  } finally {
    busy.value = false
  }
}
function enter(event: KeyboardEvent) {
  if (event.shiftKey || isComposingKey(event)) return
  event.preventDefault()
  if (event.target instanceof HTMLInputElement && !linking.value) field.value?.focus()
  else void submit()
}
</script>

<template>
  <dialog ref="dialog" aria-label="自定义分支" @close="emit('close')" @keydown.stop @cancel="busy && $event.preventDefault()">
    <form class="node-options" @submit.prevent="submit">
      <h3><GitBranch :size="20" />自定义分支</h3>
      <div class="route">
        <span>{{ graph.labels.get(from) }}</span>
        <div><b>{{ condition.trim() || '条件' }}</b><ArrowRight :size="16" /></div>
        <span>{{ end || '下一步' }}</span>
      </div>
      <label>分支条件
        <input v-model="condition" autofocus required :disabled="busy" placeholder="例如，金额超过 5000 元" maxlength="5000" @keydown.enter="enter" />
      </label>
      <p v-if="repeated">已有相同的分支条件，请确认是否要再次使用。</p>
      <div class="switch" role="group" aria-label="分支去向">
        <button type="button" :disabled="busy" :aria-pressed="!linking" @click="linking = false"><Plus :size="15" />新建步骤</button>
        <button type="button" :disabled="busy || !choices.length" :aria-pressed="linking" @click="linking = true">
          <Waypoints :size="15" />连接已有步骤
        </button>
      </div>
      <StudioSelect v-if="linking" v-model="target" :disabled="busy" :options="choices" label="已有步骤" />
      <label v-else>下一步名称
        <textarea ref="field" v-model="step" rows="2" required :disabled="busy" placeholder="例如，财务经理复核" maxlength="5000" @keydown.enter="enter" />
      </label>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="actions">
        <button type="button" :disabled="busy" @click="dialog?.close()">取消</button>
        <button type="submit" :disabled="!valid">{{ busy ? '正在添加…' : '添加分支' }}</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
dialog { width: min(450px, 94vw); padding: 22px; }
.route {
  display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 10px;
  padding: 14px; background: #f5f7fd; border-radius: 12px; font-size: 13px; color: #354464; text-align: center;
}
.route span { padding: 8px; background: white; border: 1px solid #d5dbf6; border-radius: 8px; }
.route :is(span, b) { display: -webkit-box; overflow: hidden; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
.route div { color: #5046e5; max-width: 116px; }
.switch { display: flex; background: var(--surface-soft); border-radius: 10px; padding: 3px; border: 1px solid var(--border); }
.switch button { display: flex; justify-content: center; gap: 6px; flex: 1; border: 0; background: transparent; }
.switch button[aria-pressed=true] { color: var(--primary-strong); background: white; box-shadow: 0 1px 6px #31446a24; }
button:disabled { opacity: .55; cursor: default; }
textarea { resize: vertical; }
</style>
