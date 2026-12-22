<script setup lang="ts">
import { Code2 } from '@lucide/vue'
const sourceOnly = defineModel<boolean>('sourceOnly')
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, watch } from 'vue'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,

  LoaderCircle,
  LayoutGrid,
  History,
  Trash2,
} from '@lucide/vue'
import { countBreaks } from '../utils/extractMermaidBlocks'
import { historyShortcut, indentSelection, isComposingKey, preserveLineEndings } from '../utils/editorInteraction'
import type { EditorHistory, EditorSnapshot } from '../utils/editorSessions'
import type { DiagramExample } from '../types/diagram'

const ExampleGallery = defineAsyncComponent(() => import('./ExampleGallery.vue'))
const browsing = ref(false)
const exampleCount = ref<number>()
onMounted(() => {
  // Preload just the catalog. Images stay in the lazy gallery.
  void import('../data/gallery').then(({ gallery }) => { exampleCount.value = gallery.length }).catch(() => {})
})
const props = defineProps<{
  converting: boolean
  modelValue: string
  examples: DiagramExample[]
  errorMessage: string
  fenceLine?: number
  exporting: boolean
  issue?: { hint: string; line: number }
  canRecover: boolean
  isRendering: boolean
  collapsed: boolean
  diagramCount: number
  isMarkdownInput: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string, caret?: number, history?: boolean]
  'update:collapsed': [value: boolean]
  example: [value: DiagramExample]
  versions: []
  replaceAll: []
  retry: []
  locate: []
  locateFence: []
  completeFence: []
  recover: []
  clear: []
}>()

const textarea = ref<HTMLTextAreaElement | null>(null)
const history = { undo: shallowReactive<EditorSnapshot[]>([]), redo: shallowReactive<EditorSnapshot[]>([]) }
const HISTORY_LIMIT = 100
const HISTORY_CHARACTER_LIMIT = 2_000_000
let currentEditorValue = props.modelValue
let pendingSnapshot: EditorSnapshot | null = null

const editorValue = computed({
  get: () => props.modelValue.replace(/\r\n?/g, '\n'),
  set: commitEditorValue,
})
const canUndo = computed(() => history.undo.length > 0)
const canRedo = computed(() => history.redo.length > 0)
const linkedLine = ref(0)
function locateLine(number: number, keepFocus = false) {
  const target = textarea.value
  if (!target) return
  let start = 0
  const value = target.value
  for (let i = 1; i < number; i++) {
    const end = value.indexOf('\n', start)
    if (end < 0) break
    start = end + 1
  }
  const end = value.indexOf('\n', start)
  linkedLine.value = keepFocus ? number : 0
  if (!keepFocus) target.focus({ preventScroll: true })
  else start += value.slice(start, end < 0 ? undefined : end).match(/^\s*/)?.[0].length ?? 0
  target.setSelectionRange(start, end < 0 ? value.length : end)
  target.scrollTop = Math.max(0, (number - 1) * lineHeight - target.clientHeight / 3)
  target.scrollLeft = 0
}
// Remote text starts a new local editing session. A normal undo must never
// turn a received revision into an outgoing edit on this computer.
function resetHistory(value: string) {
  history.undo.length = 0
  history.redo.length = 0
  pendingSnapshot = null
  currentEditorValue = value
}
function saveSession(): EditorHistory {
  return { current: createSnapshot(), undo: [...history.undo], redo: [...history.redo] }
}
function restoreSession(session: EditorHistory) {
  if (session.current.value !== currentEditorValue) return
  history.undo.push(...session.undo)
  history.redo.push(...session.redo)
  restoreSelection(session.current, false)
}
defineExpose({ openGallery: () => { browsing.value = true }, canUndo, canRedo, navigateHistory, locateLine, resetHistory, saveSession, restoreSession })

const lineCount = computed(() => countBreaks(editorValue.value) + 1)

// One text run for the viewport, plus a spare line above and below for fractional scroll.
const lineHeight = 24
const scrollTop = ref(0)
const rows = ref(0)
const skipped = computed(() => Math.max(0, Math.floor(scrollTop.value / lineHeight) - 1))
const numbers = computed(() => Array.from(
  { length: Math.min(rows.value, lineCount.value - skipped.value) },
  (_, index) => skipped.value + index + 1,
).join('\n'))
const resize = new ResizeObserver(([entry]) => {
  rows.value = Math.ceil(entry.borderBoxSize[0].blockSize / lineHeight) + 2
  if (textarea.value) scrollTop.value = textarea.value.scrollTop
})
onMounted(() => resize.observe(textarea.value!))
onBeforeUnmount(() => resize.disconnect())

const status = computed(() => {
  if (props.converting) return { label: '文字预览', className: 'is-idle', icon: Code2 }
  if (props.isRendering) return { label: '正在渲染', className: 'is-loading', icon: LoaderCircle }
  if (props.fenceLine && (!props.diagramCount || !props.errorMessage)) {
    return { label: '已识别 ' + props.diagramCount + ' 张 · 有遗漏', className: 'is-warning', icon: AlertTriangle }
  }
  if (props.errorMessage) return { label: '语法有误', className: 'is-error', icon: AlertTriangle }
  if (!props.modelValue.trim()) return { label: '等待输入', className: 'is-idle', icon: Code2 }
  if (props.isMarkdownInput) {
    return {
      label: `已识别 ${props.diagramCount} 张`,
      className: 'is-valid',
      icon: CheckCircle2,
    }
  }
  return { label: '语法有效', className: 'is-valid', icon: CheckCircle2 }
})

function createSnapshot(): EditorSnapshot {
  const target = textarea.value
  return {
    value: currentEditorValue,
    selectionStart: target?.selectionStart ?? currentEditorValue.length,
    selectionEnd: target?.selectionEnd ?? currentEditorValue.length,
    direction: target?.selectionDirection ?? 'none',
    scrollTop: target?.scrollTop ?? 0,
    scrollLeft: target?.scrollLeft ?? 0,
  }
}

function pushHistory(stack: EditorSnapshot[], snapshot: EditorSnapshot) {
  stack.push(snapshot)
  while (stack.length > HISTORY_LIMIT) stack.shift()

  let storedCharacters = stack.reduce((total, item) => total + item.value.length, 0)
  while (stack.length > 1 && storedCharacters > HISTORY_CHARACTER_LIMIT) {
    storedCharacters -= stack[0].value.length
    stack.shift()
  }
}

function handleBeforeInput(event: InputEvent) {
  if (event.defaultPrevented || (pendingSnapshot && event.isComposing)) return
  pendingSnapshot = createSnapshot()
  const { data, inputType } = event
  // Chromium may expand one multiline insertion into thousands of input events.
  if (!event.cancelable || event.isComposing || !data || data.length < 256 || !/[\r\n]/.test(data)) return
  if (inputType !== 'insertText' && inputType !== 'insertFromPaste') return
  event.preventDefault()
  const target = event.target as HTMLTextAreaElement
  target.setRangeText(data.replace(/\r\n?/g, '\n'), target.selectionStart, target.selectionEnd, 'end')
  target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType, data }))
  // setRangeText moves the caret without scrolling it into the visible area.
  const top = countBreaks(target.value.slice(0, target.selectionEnd)) * lineHeight
  target.scrollTop = Math.min(top, Math.max(target.scrollTop, top + 2 * lineHeight - target.clientHeight))
}

function commitEditorValue(value: string) {
  value = preserveLineEndings(currentEditorValue, value)
  const before = pendingSnapshot
  pendingSnapshot = null
  if (value === currentEditorValue) return
  const whole = before?.selectionStart === 0 && before.selectionEnd === editorValue.value.length
  if (whole && value.trim()) emit('replaceAll')
  pushHistory(history.undo, before ?? createSnapshot())
  history.redo.length = 0
  currentEditorValue = value
  emit('update:modelValue', value, before && !whole ? textarea.value?.selectionStart : undefined)
}

function navigateHistory(action: 'undo' | 'redo', restoreFocus = true) {
  const snapshot = history[action].pop()
  if (!snapshot) return
  pushHistory(action === 'undo' ? history.redo : history.undo, createSnapshot())
  currentEditorValue = snapshot.value
  pendingSnapshot = null
  emit('update:modelValue', snapshot.value, undefined, true)
  nextTick(() => restoreSelection(snapshot, restoreFocus))
}

function restoreSelection(snapshot: EditorSnapshot, focus: boolean) {
  const target = textarea.value
  if (!target) return
  if (focus) target.focus()
  target.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd, snapshot.direction)
  target.scrollTop = snapshot.scrollTop
  target.scrollLeft = snapshot.scrollLeft
}

function handleEditorShortcut(event: KeyboardEvent) {
  const action = historyShortcut(event)
  if (action) {
    event.preventDefault()
    navigateHistory(action)
    return
  }
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey || isComposingKey(event)) return
  const target = event.target as HTMLTextAreaElement
  const edit = indentSelection(target.value, target.selectionStart, target.selectionEnd, event.shiftKey)
  if (edit.text === target.value.slice(edit.from, edit.to)) return
  event.preventDefault()
  pendingSnapshot = createSnapshot()
  target.setRangeText(edit.text, edit.from, edit.to)
  target.setSelectionRange(edit.start, edit.end, pendingSnapshot.direction)
  commitEditorValue(target.value)
}

watch(
  () => props.modelValue,
  (value) => {
    linkedLine.value = 0
    if (value === currentEditorValue) return
    pushHistory(history.undo, createSnapshot())
    history.redo.length = 0
    pendingSnapshot = null
    currentEditorValue = value
  },
)
</script>

<template>
  <section
    class="panel editor-panel"
    :class="{ 'is-collapsed': collapsed }"
    :aria-labelledby="collapsed ? undefined : 'editor-title'"
    :aria-label="collapsed ? 'Markdown 或 Mermaid 源码' : undefined"
  >
    <header class="panel-header editor-header">
      <div class="panel-title-wrap">
        <div class="modes" v-if="!collapsed">
          <button type="button" :aria-pressed="sourceOnly" @click="sourceOnly = true">源码</button>
          <button type="button" :aria-pressed="!sourceOnly" @click="sourceOnly = false">分屏</button>
        </div>
        <h2 id="editor-title" class="visually-hidden">Markdown / Mermaid</h2>
      </div>

      <div class="editor-header-actions">
        <span class="render-status" :class="status.className">
          <component
            :is="status.icon"
            :size="14"
            :class="{ spinning: status.className === 'is-loading' }"
          />
          <span class="status-label">{{ status.label }}</span>
        </span>

        <button
          class="collapse-button"
          type="button"
          aria-controls="editor-content"
          :aria-expanded="!collapsed"
          :aria-label="collapsed ? '展开源码面板' : '收起源码面板'"
          :title="collapsed ? '展开代码面板' : '收起代码面板'"
          @click="emit('update:collapsed', !collapsed)"
        >
          <Code2 v-if="collapsed" :size="17" aria-hidden="true" />
          <span>{{ collapsed ? '源码' : '画布' }}</span>
          <ChevronRight v-if="collapsed" :size="15" aria-hidden="true" />
          <ChevronLeft v-else :size="17" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div id="editor-content" v-show="!collapsed" class="editor-content">
      <div class="example-bar">
        <button type="button" class="example-label" aria-haspopup="dialog" aria-label="快速示例" title="搜索并试用示例，确认替换前不会修改当前文档" @click="browsing = true">
          <LayoutGrid :size="15" /><span>快速示例</span><b v-if="exampleCount" class="example-count">{{ exampleCount }}</b>
        </button>
        <ExampleGallery v-if="browsing" @close="browsing = false" @choose="emit('example', $event)" />
        <div class="example-list" aria-label="Mermaid 示例">
          <button
            v-for="example in examples"
            :key="example.id"
            class="example-button"
            type="button"
            :title="example.id === 'flowchart' ? '恢复默认示例' : '试用' + example.name + '示例'"
            @click="emit('example', example)"
          >
            {{ example.name }}
          </button>
        </div>
        <div class="editor-actions">
          <button class="text-button" type="button" title="查看和保存本地历史版本" aria-label="版本历史" @click="emit('versions')">
            <History :size="15" />
            版本
          </button>
          <button title="清空整份源码，操作前会保留历史版本" class="text-button text-button--danger" type="button" :disabled="!modelValue" @click="emit('clear')">
            <Trash2 :size="15" />
            清空
          </button>
        </div>
      </div>

      <slot />
      <div class="code-editor" :class="{ 'has-error': errorMessage }" :style="{ '--line-height': lineHeight + 'px' }">
        <div class="line-gutter" aria-hidden="true" :style="{ '--digits': String(lineCount).length }">
          <div :style="{ transform: 'translateY(' + (skipped * lineHeight - scrollTop) + 'px)' }">{{ numbers }}</div>
        </div>
        <textarea
          ref="textarea"
          v-model="editorValue"
          class="code-input"
          @focus="linkedLine = 0"
          :style="linkedLine ? { backgroundPositionY: (linkedLine - 1) * lineHeight + 17 - scrollTop + 'px' } : undefined"
          :class="{ linked: linkedLine }"
          aria-label="Markdown 或 Mermaid 源码编辑器"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          wrap="off"
          placeholder="在这里粘贴 Markdown 文档或 Mermaid 代码…"
          @beforeinput="handleBeforeInput"
          @scroll="scrollTop = ($event.target as HTMLTextAreaElement).scrollTop"
          @keydown="handleEditorShortcut"
        />
      </div>

      <div v-if="fenceLine" class="error-card fence-warning" role="status">
        <AlertTriangle :size="17" />
        <div>
          <strong>第 {{ fenceLine }} 行的 Mermaid 代码块未结束</strong>
          <span>这段内容暂未计入图表。可在文末补齐标记。</span>
          <div class="repair-actions">
            <button type="button" @click="emit('locateFence')">定位开头</button>
            <button type="button" :disabled="exporting" @click="emit('completeFence')">补齐结束标记</button>
          </div>
        </div>
      </div>
      <div v-if="errorMessage && (!fenceLine || diagramCount)" class="error-card" role="alert">
        <AlertTriangle :size="17" />
        <div>
          <strong>{{ issue?.hint || '内容暂时无法渲染' }}</strong>
          <div class="repair-actions">
            <button type="button" @click="emit('locate')">前往第 {{ issue?.line ?? 1 }} 行</button>
            <button type="button" :disabled="isRendering" @click="emit('retry')">重试渲染</button>
            <button v-if="canRecover" type="button" :disabled="isRendering" @click="emit('recover')">查看上次可用版</button>
          </div>
          <details><summary>技术详情</summary><pre>{{ errorMessage }}</pre></details>
        </div>
      </div>

      <footer class="editor-footer">
        <span>{{ isMarkdownInput ? 'Markdown' : 'Mermaid' }}</span>
        <span>
          {{ lineCount }} 行 · {{ modelValue.length }} 个字符{{
            isMarkdownInput ? ` · ${diagramCount} 张图` : ''
          }}
        </span>
      </footer>
    </div>
  </section>
</template>

<style scoped>
.editor-header {
  flex: 0 0 48px;
  min-height: 48px;
  padding: 4px 10px;
}

.editor-header .panel-icon {
  width: 28px;
  height: 28px;
}

.editor-header-actions {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 0 0 auto;
  min-width: 0;
  margin-left: auto;
}

.collapse-button {
  display: flex; gap:3px; font-size:12px; justify-content:center;
  place-items: center;
  flex: 0 0 30px;
  width: 30px;
  height: 30px;
  padding: 0;
  color: var(--text-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  cursor: pointer;
  transition: color 150ms ease, border-color 150ms ease, background 150ms ease;
}

.editor-panel:not(.is-collapsed) .collapse-button { flex-basis:auto; width:auto; padding-inline:7px }
.is-collapsed .collapse-button { flex-direction: column; width: 36px; height: auto; flex-basis: auto; gap: 5px; padding: 8px 0; font-weight: 550; }
.collapse-button:is(:hover, :focus-visible):enabled {
  color: var(--primary-strong);
  border-color: #bbb6f6;
  background: #f8f7ff;
}

.editor-content {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.render-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 999px;
  color: var(--text-muted);
  background: var(--surface-soft);
  font-size: 12px;
  font-weight: 650;
}

.render-status.is-valid {
  color: #13795b;
  border-color: transparent;
  background: #effbf7;
}

.render-status.is-error {
  color: #b43b4d;
  border-color: #f1c1c8;
  background: #fff4f5;
}

.render-status.is-loading {
  color: var(--primary-strong);
  border-color: #d9d6ff;
  background: #f4f3ff;
}

.example-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-soft);
}

.example-count { background: #dedfff; padding: 1px 5px; border-radius: 8px; font-size: 11px; font-variant-numeric: tabular-nums; }
.example-label:hover { background: #e3e4ff; }
.example-label {
  display: inline-flex; align-items: center; gap: 5px; cursor: pointer;
  border: 0; border-radius: 7px; padding: 7px; background: #eeefff;
  flex: 0 0 auto;
  color: var(--primary-strong);
  font-size: 12px;
  font-weight: 650;
}

.example-list {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.example-button,
.text-button {
  border: 0;
  color: var(--text-secondary);
  background: transparent;
  font: inherit;
  cursor: pointer;
}

.example-button {
  flex: 0 0 auto;
  padding: 6px 9px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  font-size: 12px;
  font-weight: 600;
  transition: 160ms ease;
}

.example-button:hover {
  color: var(--primary-strong);
  border-color: #c5c1ff;
  background: #f7f6ff;
}

.editor-actions {
  display: flex;
  align-items: center;
  gap: 3px;
  margin-left: auto;
}

.text-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: 0 0 auto;
  padding: 6px 7px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 600;
}

.text-button:hover {
  color: var(--text-primary);
  background: var(--surface-hover);
}

.text-button--danger:hover {
  color: #b4233b;
  background: #fff0f2;
}

.code-editor {
  display: grid;
  grid-template: minmax(0, 1fr) / auto minmax(0, 1fr);
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
  background: white;
  transition: box-shadow 160ms ease;
}

.code-editor:focus-within {
  box-shadow: inset 3px 0 0 var(--primary);
}

.code-editor.has-error {
  box-shadow: inset 3px 0 0 #d84c61;
}

.line-gutter,
.code-input {
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  margin: 0;
  padding-top: 17px;
  padding-bottom: 22px;
  font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
  font-size: 13.5px;
  line-height: var(--line-height);
  tab-size: 2;
}

.line-gutter {
  width: max(var(--gutter-width, 52px), calc(var(--digits) * 1ch + 22px));
  overflow: clip;
  white-space: pre;
  text-align: right;
  padding-right: 14px;
  color: var(--text-faint);
  border-right: 1px solid var(--border);
  background: var(--surface-soft);
  user-select: none;
}

.code-input {
  width: 100%;
  resize: none;
  scrollbar-gutter: stable;
  padding-right: 20px;
  padding-left: 18px;
  border: 0;
  outline: 0;
  color: #303954;
  caret-color: var(--primary-strong);
  background: transparent;
}

.code-input.linked {
  background-image: linear-gradient(#ebeaff, #ebeaff);
  background-repeat: no-repeat;
  background-size: 100% var(--line-height);
}

.code-input::selection {
  color: #26214f;
  background: #dddafe;
}

.code-input::placeholder {
  color: #a4aaba;
}

.error-card {
  display: flex;
  gap: 10px;
  max-height: 142px;
  overflow: auto;
  padding: 12px 16px;
  color: #8f2638;
  border-top: 1px solid #f0c2c9;
  background: #fff6f7;
  font-size: 12px;
}

.render-status.is-warning, .fence-warning { color: #91440e; border-color: #f2d8ac; background: #fff8e9; }
.fence-warning { padding-block: 10px; }
.fence-warning .repair-actions { margin-bottom: 0; }

.error-card > svg {
  flex: 0 0 auto;
  margin-top: 1px;
}

.error-card strong {
  display: block;
  margin-bottom: 5px;
  font-size: 12px;
}

.error-card > div { min-width: 0; }
.repair-actions { display: flex; gap: 14px; flex-wrap: wrap; margin-block: 6px; }
.repair-actions button, .error-card summary { padding: 0; color: inherit; font: inherit; cursor: pointer; background: transparent; border: 0; }
.repair-actions button { color: var(--primary-strong); font-weight: 600; }
.repair-actions button:hover, .error-card summary:hover { text-decoration: underline; }
.error-card pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font: 11.5px/1.55 "SFMono-Regular", Consolas, monospace;
}

.editor-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 40px;
  padding: 8px 14px;
  color: var(--text-faint);
  border-top: 1px solid var(--border);
  background: var(--surface-soft);
  font-size: 11.5px;
}

.editor-footer span {
  display: inline-flex;
  align-items: center;
}

.editor-footer span:first-child { margin-left: 39px; }

@container (width < 600px) {
  .example-bar { gap: 5px; padding-inline: 8px; }
  .example-button { padding-inline: 5px; }
  .text-button { padding-inline: 4px; }
}

@container (width < 468px) {
  .editor-header, .editor-header-actions, .panel-title-wrap { gap: 5px; }
  .editor-header { padding-inline: 8px; }
  .panel-title { font-size: 13px; white-space: nowrap; }
  .render-status { padding-inline: 6px; gap: 4px; font-size: 11px; }
  .example-bar { gap: 4px; padding-inline: 8px; }
  .editor-footer { padding-inline: 10px; gap: 6px; }
  .line-gutter { --gutter-width: 40px; padding-right: 9px; }
  .code-input { padding-inline: 12px; }
  .example-label span { display: none; }
  .text-button { padding-inline: 5px; }
}

@container (width < 412px) {
  .example-label { padding-inline: 4px; gap: 3px; }
  .example-button { padding-inline: 3px; }
  .editor-actions { flex-shrink: 0; }
  .editor-actions .text-button { gap: 3px; padding-inline: 3px; }
}

@container (354px <= width < 412px) {
  .editor-header .panel-icon {
    display: none;
  }
}

.editor-panel.is-collapsed {
  width: 50px;
}

.editor-panel.is-collapsed .editor-header {
  flex: 1 1 auto;
  flex-direction: column;
  justify-content: flex-start;
  width: 100%;
  min-height: 0;
  padding: 8px 6px;
  border-bottom: 0;
}

.editor-panel.is-collapsed .panel-title-wrap {
  flex-direction: column;
  gap: 8px;
}

.editor-panel.is-collapsed .panel-title,
.editor-panel.is-collapsed .render-status {
  display: none;
}

.editor-panel.is-collapsed .editor-header-actions {
  order: -1;
  flex-direction: column;
  margin-left: 0;
}
.modes { display:flex; padding:3px; border-radius:10px; background:#f1f4fa }
.modes button { padding:5px 12px; color:#526080; background:none; border:none; border-radius:7px; cursor:pointer; font-size:13px }
.modes button[aria-pressed=true] { background:white; color:var(--primary-strong); box-shadow:0 1px 4px #29336720 }
</style>
