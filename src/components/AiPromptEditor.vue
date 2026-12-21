<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { RotateCcw, TextQuote, Undo2 } from '@lucide/vue'
import { DEFAULT_SYSTEM_PROMPT, MAX_SYSTEM_PROMPT, promptError } from '../utils/aiPrompt'
import { isComposingKey } from '../utils/editorInteraction'

const props = defineProps<{ value: string; cloud: boolean; save: (text: string) => void }>()
const emit = defineEmits<{ close: [saved: boolean] }>()
const input = ref<HTMLTextAreaElement>()
const original = ref(props.value)
const draft = ref(props.value)
const beforeReset = ref<string>()
const error = ref('')
const colorFills = computed(() => [...draft.value.matchAll(/\bstyle\s+ID\s+fill:\s*(#[0-9a-f]{6})\b/gi)].slice(0, 4))
const validation = computed(() => promptError(draft.value))
const conflict = computed(() => original.value !== props.value && draft.value !== props.value)

function focusStart() {
  const area = input.value
  if (!area) return
  area.setSelectionRange(0, 0)
  area.focus({ preventScroll: true })
  area.scrollTop = 0
}
onMounted(focusStart)
watch(() => props.value, value => {
  if (draft.value === original.value || draft.value === value) original.value = draft.value = value
})

function locatePalette() {
  const first = colorFills.value[0]
  const area = input.value
  if (!first || !area) return
  const end = first.index + first[0].length
  // Measure wrapped lines without changing the user's text or its undo history.
  const measure = area.cloneNode(false) as HTMLTextAreaElement
  measure.removeAttribute('id')
  measure.style.cssText = 'position:absolute;visibility:hidden;height:1px;width:' + area.offsetWidth + 'px'
  measure.value = area.value.slice(0, end)
  area.after(measure)
  const top = measure.scrollHeight
  measure.remove()
  area.focus({ preventScroll: true })
  area.setSelectionRange(end - first[1].length, end)
  area.scrollTop = top - area.clientHeight / 2
}
function restore() {
  error.value = ''
  if (beforeReset.value !== undefined) {
    draft.value = beforeReset.value
    beforeReset.value = undefined
  } else {
    beforeReset.value = draft.value
    draft.value = DEFAULT_SYSTEM_PROMPT
  }
  nextTick(focusStart)
}
function submit() {
  if (validation.value || conflict.value || draft.value === props.value) return
  try {
    props.save(draft.value)
    emit('close', true)
  } catch (e) { error.value = (e as Error).message }
}
function keydown(event: KeyboardEvent) {
  if (isComposingKey(event) || event.repeat) return
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close', false)
  } else if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
    event.preventDefault()
    submit()
  }
}
</script>

<template>
  <form class="prompt-editor" @submit.prevent="submit" @keydown="keydown">
    <div class="body">
      <header>
        <label for="assistant-prompt"><TextQuote :size="17" />系统提示词</label>
        <span>{{ draft === DEFAULT_SYSTEM_PROMPT ? '默认' : '自定义' }}</span>
        <button v-if="colorFills.length" type="button" class="locate" @click="locatePalette">
          <span aria-hidden="true"><i v-for="match in colorFills" :key="match.index" :style="{ background: match[1] }" /></span>
          定位配色
        </button>
        <button type="button" class="reset" :disabled="draft === DEFAULT_SYSTEM_PROMPT && beforeReset === undefined"
          @click="restore">
          <Undo2 v-if="beforeReset !== undefined" :size="14" /><RotateCcw v-else :size="14" />
          {{ beforeReset !== undefined ? '撤销恢复' : '恢复默认' }}
        </button>
      </header>
      <p id="prompt-hint">可修改绘图规则、配色和回答方式。建议保留输出完整 Mermaid 代码块的要求。</p>
      <textarea id="assistant-prompt" ref="input" v-model="draft" aria-describedby="prompt-hint prompt-feedback"
        :aria-invalid="!!validation" spellcheck="false" autocomplete="off"
        @input="beforeReset = undefined; error = ''" />
      <div id="prompt-feedback" class="feedback">
        <p v-if="conflict" role="alert">其他标签页已更新提示词。取消可查看新版，或
          <button type="button" class="overwrite" @click="original = value">保留本次编辑</button>
        </p>
        <p v-else-if="validation || error" role="alert">{{ validation || error }}</p>
        <p v-else>{{ cloud ? '将同步到 WebDAV' : '保存在本机' }}，随每次提问发给模型。请勿填写密钥或隐私信息。</p>
        <span :class="{ warn: validation }">{{ draft.length }} / {{ MAX_SYSTEM_PROMPT }}</span>
      </div>
    </div>
    <footer>
      <small v-if="draft !== value">未保存</small>
      <button type="button" @click="emit('close', false)">取消</button>
      <button type="submit" class="primary" :disabled="!!validation || conflict || draft === value">保存提示词</button>
    </footer>
  </form>
</template>

<style scoped>
.prompt-editor, .body { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.body { padding: 17px 26px; gap: 8px; }
header, label, button, .feedback, footer { display: flex; align-items: center; gap: 8px; }
label { font-size: 15px; font-weight: 600; }
label svg { color: var(--primary-strong); }
header > span { margin-right: auto; color: var(--primary-strong); background: #eeeefe; font-size: 11px; padding: 1px 7px; border-radius: 6px; }
p, small, .feedback { margin: 0; color: var(--text-faint); font-size: 12px; line-height: 1.6; }
textarea {
  flex: 1; min-height: 0; resize: none; border: 1px solid var(--border-strong); border-radius: 10px;
  padding: 12px 15px; color: var(--text-primary); font: 13px/1.8 var(--font-sans);
  scrollbar-width: thin; overscroll-behavior: contain; overflow-wrap: anywhere;
}
textarea:focus { outline: none; border-color: #8783f7; box-shadow: 0 0 0 3px #eeedff; }
textarea[aria-invalid=true] { border-color: #d6586b; box-shadow: none; }
.feedback { justify-content: space-between; }
.feedback span { white-space: nowrap; font-variant-numeric: tabular-nums; }
[role=alert], .warn { color: #b62942; }
button { font: 550 12.5px var(--font-sans); cursor: pointer; background: white; color: var(--text-secondary);
  border: 1px solid var(--border-strong); height: 35px; padding: 0 13px; border-radius: 8px; }
button:hover:enabled { background: var(--surface-hover); }
button:disabled { opacity: .5; cursor: default; }
.locate, .reset, .overwrite { border: none; color: var(--primary-strong); height: 29px; padding: 0 7px; }
.locate span { display: flex; padding-left: 3px; }
.locate i { width: 13px; height: 13px; border: 1px solid #1e285938; border-radius: 50%; margin-left: -3px; }
.overwrite { display: inline; height: auto; padding: 0; }
footer { padding: 16px 26px; justify-content: flex-end; border-top: 1px solid var(--border); }
small { margin-right: auto; }
.primary { border-color: transparent; color: white; background: var(--primary-strong); }
.primary:hover:enabled { background: #413fc5; }
</style>
