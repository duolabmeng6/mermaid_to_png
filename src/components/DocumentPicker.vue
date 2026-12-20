<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import {
  Box, ChartGantt, Check, ChevronDown, Cloud, File, Files, FileText, MessagesSquare,
  Network, Pencil, Search, SearchX, Workflow,
} from '@lucide/vue'
import type { DavSync } from '../composables/useDavSync'
import { isComposingKey } from '../utils/editorInteraction'
import { extractMermaidBlocks } from '../utils/extractMermaidBlocks'
import { diagramHeader } from '../utils/mermaidSourceLines'
import { MAX_TITLE_LENGTH, searchDocuments, type WorkDocument } from '../utils/workDocuments'

const props = defineProps<{ documents: WorkDocument[]; active?: WorkDocument; disabled: boolean; stateOf: DavSync['stateOf'] }>()
const emit = defineEmits<{ select: [id: string]; rename: [event: Event]; remote: [] }>()
const id = useId()
const native = Object.hasOwn(HTMLElement.prototype, 'popover')
const root = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const panel = ref<HTMLElement>()
const search = ref<HTMLInputElement>()
const open = ref(false)
const query = ref('')
const cursor = ref(0)
const modified = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
})

// Inspect only a short prefix when opening the picker, even for multi-MiB documents.
function describe(code: string) {
  if (!code) return { icon: File, type: '空白文档', tone: 'slate' }
  const blocks = extractMermaidBlocks(code.slice(0, 2048))
  if (blocks.length > 1) return { icon: Files, type: '多图文档', tone: 'blue' }
  const header = diagramHeader(blocks[0]?.code ?? '')?.text ?? ''
  if (/^(flowchart|graph)\b/.test(header)) return { icon: Workflow, type: '流程图', tone: 'indigo' }
  if (/^mindmap\b/.test(header)) return { icon: Network, type: '脑图', tone: 'teal' }
  if (/^sequenceDiagram\b/.test(header)) return { icon: MessagesSquare, type: '时序图', tone: 'blue' }
  if (/^classDiagram\b/.test(header)) return { icon: Box, type: '类图', tone: 'amber' }
  if (/^gantt\b/.test(header)) return { icon: ChartGantt, type: '甘特图', tone: 'teal' }
  return { icon: FileText, type: '文档', tone: 'slate' }
}
const recent = computed(() => searchDocuments(props.documents, '', 'updatedAt', true).map(doc => ({
  id: doc.id, title: doc.title, date: modified.format(new Date(doc.updatedAt)), ...describe(doc.code),
  storage: doc.sync ? props.stateOf(doc).title : '仅本地',
})))
const matches = computed(() => {
  const key = query.value.trim().toLowerCase()
  return key ? recent.value.filter(doc => doc.title.toLowerCase().includes(key)) : recent.value
})
const highlighted = computed(() => matches.value[cursor.value] && id + '-item-' + cursor.value)

function reveal() {
  nextTick(() => {
    if (open.value && highlighted.value) document.getElementById(highlighted.value)?.scrollIntoView({ block: 'nearest' })
  })
}

watch(query, () => { cursor.value = 0; reveal() }, { flush: 'sync' })

function setOpen(show: boolean) {
  open.value = show
  if (!show) return
  query.value = ''
  cursor.value = Math.max(0, matches.value.findIndex(doc => doc.id === props.active?.id))
  if (native && !CSS.supports('top: anchor(bottom)')) {
    const { bottom, left } = root.value!.getBoundingClientRect()
    Object.assign(panel.value!.style, { top: bottom + 8 + 'px', left: left + 'px' })
  }
  if (!native) nextTick(focusSearch)
}

function focusSearch() {
  if (!open.value) return
  search.value?.focus({ preventScroll: true })
  reveal()
}

function close(restoreFocus = false) {
  if (!open.value) return
  if (native) panel.value?.hidePopover()
  else setOpen(false)
  if (restoreFocus) trigger.value?.focus({ preventScroll: true })
}

function toggle(event: MouseEvent) {
  if (props.disabled) event.preventDefault()
  else if (!native) setOpen(!open.value)
}

function choose(doc?: { id: string }) {
  if (!doc || props.disabled) return
  close(true)
  if (doc.id !== props.active?.id) emit('select', doc.id)
}

function navigate(event: KeyboardEvent) {
  if (event.target instanceof HTMLButtonElement && event.key !== 'Escape') return
  if (isComposingKey(event) || event.ctrlKey || event.metaKey || event.altKey) return
  const count = matches.value.length
  switch (event.key) {
    case 'Escape': close(true); break
    case 'Tab':
      if (!event.shiftKey) return
      close(true)
      break
    case 'Enter': choose(matches.value[cursor.value]); break
    case 'ArrowDown': case 'ArrowUp':
      if (count) cursor.value = (cursor.value + (event.key === 'ArrowDown' ? 1 : -1) + count) % count
      reveal()
      break
    default: return
  }
  event.preventDefault()
  event.stopPropagation()
}

// Light dismissal for browsers without the Popover API.
if (!native) watch(open, (visible, _, cleanup) => {
  if (!visible) return
  const outside = (event: PointerEvent) => { if (!root.value?.contains(event.target as Node)) close() }
  document.addEventListener('pointerdown', outside, true)
  cleanup(() => document.removeEventListener('pointerdown', outside, true))
})

function cancelRename(event: KeyboardEvent) {
  if (isComposingKey(event)) return
  const input = event.target as HTMLInputElement
  input.value = props.active?.title ?? ''
  input.blur()
}
</script>

<template>
  <div ref="root" class="document-picker" :class="{ expanded: open }"
    @focusout="event => { if (event.relatedTarget && !root?.contains(event.relatedTarget as Node)) close() }">
    <label class="document-title">
      <Cloud v-if="active?.sync" :size="16" aria-hidden="true" /><FileText v-else :size="16" aria-hidden="true" />
      <input aria-label="文档名称" :value="active?.title" :title="active?.title + ' · 点击重命名'" :maxlength="MAX_TITLE_LENGTH"
        :disabled="disabled" @change="emit('rename', $event)" @keydown.esc="cancelRename"
        @keydown.enter="!isComposingKey($event) && ($event.target as HTMLInputElement).blur()" />
      <Pencil :size="13" aria-hidden="true" />
    </label>
    <button ref="trigger" class="document-switch" type="button" aria-label="选择文档" title="切换文档"
      :aria-disabled="disabled" :aria-expanded="open" aria-haspopup="dialog" :aria-controls="id"
      :popovertarget="native ? id : undefined" @click="toggle" @keydown.down.prevent="trigger?.click()">
      <ChevronDown :size="16" aria-hidden="true" />
    </button>
    <section ref="panel" :id="id" class="switch-panel" role="dialog" aria-label="切换文档"
      :hidden="!native && !open" :popover="native ? 'auto' : undefined"
      @beforetoggle="setOpen($event.newState === 'open')" @toggle="focusSearch" @keydown="navigate">
      <template v-if="open">
        <label class="switch-search">
          <Search :size="17" aria-hidden="true" />
          <input ref="search" v-model="query" type="search" role="combobox" aria-label="搜索文档名称"
            autocomplete="off" placeholder="搜索文档名称" aria-autocomplete="list" aria-expanded="true"
            :aria-controls="id + '-list'" :aria-activedescendant="highlighted" />
        </label>
        <div class="switch-caption" @mousedown.prevent>
          <span role="status">{{ query.trim() ? '搜索结果' : '本地文档' }} · {{ matches.length }} 份</span>
          <button type="button" class="remote-link" @click="close(); emit('remote')"><Cloud :size="14" />远端 WebDAV</button>
        </div>
        <ul :id="id + '-list'" role="listbox" aria-label="本地文档" @mousedown.prevent>
          <li v-for="(doc, index) in matches" :id="id + '-item-' + index" :key="doc.id"
            role="option" :aria-label="doc.title" :aria-description="[doc.type, doc.storage, doc.date].filter(Boolean).join(' · ')"
            :aria-selected="doc.id === active?.id" :class="{ highlighted: index === cursor }"
            @pointermove="cursor = index" @click="choose(doc)">
            <span class="kind" :class="doc.tone"><component :is="doc.icon" :size="17" aria-hidden="true" /></span>
            <span class="summary">
              <strong :title="doc.title">{{ doc.title }}</strong>
              <small>{{ doc.type }} · {{ doc.storage }} · {{ doc.date }}</small>
            </span>
            <Check v-if="doc.id === active?.id" :size="17" :stroke-width="2.5" aria-hidden="true" />
          </li>
        </ul>
        <div v-if="!matches.length" class="no-match" @mousedown.prevent><SearchX :size="21" />没有找到匹配的文档</div>
        <div class="key-hints" aria-hidden="true" @mousedown.prevent>
          <span><kbd>↑</kbd><kbd>↓</kbd>选择</span><span><kbd>Enter</kbd>打开</span><span><kbd>Esc</kbd>关闭</span>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
.document-picker, .document-title, .document-switch, .switch-search, .switch-caption,
[role=option], .key-hints, .key-hints span { display: flex; align-items: center; }
.document-picker {
  position: relative;
  anchor-name: --document-picker;
  border-radius: 9px;
  background: var(--surface-soft);
  color: var(--text-muted);
  border: 1px solid var(--border);
}
.document-picker:is(:focus-within, .expanded) {
  border-color: #9b9ef6;
  box-shadow: 0 0 0 3px #5865ff12;
  background: white;
}
.document-title { gap: 8px; padding-inline: 10px; cursor: text; }
.document-title svg:first-child { color: var(--primary-strong); }
input { min-width: 0; padding: 0; background: transparent; border: 0; color: var(--text-primary); font: 13px var(--font-sans); }
input:focus { outline: none; }
.document-title input { font-size: 14px; font-weight: 600; width: clamp(135px, 12vw, 280px); text-overflow: ellipsis; }
.document-switch {
  justify-content: center; width: 36px; height: 32px; border: 0;
  border-left: 1px solid var(--border); border-radius: 0 8px 8px 0;
  background: transparent; color: inherit; cursor: pointer;
}
.document-switch:is(:hover, :focus-visible, [aria-expanded=true]) { background: #eeefff; color: var(--primary-strong); }
.document-switch[aria-disabled=true] { cursor: wait; opacity: .6; }
.document-switch[aria-expanded=true] svg { rotate: 180deg; }
.switch-panel {
  position: absolute; inset: calc(100% + 9px) auto auto -1px;
  width: max(100%, 340px); margin: 0; padding: 10px 8px 0;
  border: 1px solid var(--border-strong); border-radius: 14px;
  box-shadow: 0 14px 38px #1a25451c, 0 2px 7px #1a25450d;
  background: var(--surface); color: var(--text-secondary); overflow: hidden;
}
.switch-panel[popover] {
  position: fixed; inset: auto;
  position-anchor: --document-picker;
  top: calc(anchor(bottom) + 8px); left: anchor(left);
  width: 340px;
  width: max(anchor-size(width), 340px);
}
.switch-search {
  gap: 9px; margin-inline: 2px; padding: 0 10px; height: 36px;
  color: var(--text-muted); background: var(--surface-soft);
  border: 1px solid var(--border); border-radius: 8px;
}
.switch-search:focus-within { color: var(--primary-strong); border-color: #b3b6fa; background: white; }
.switch-search input { flex: 1; }
.switch-caption, .key-hints, small { font-size: 11.5px; color: var(--text-faint); }
.switch-caption { justify-content: space-between; padding: 12px 10px 6px; font-weight: 500; }
ul { margin: 0; padding: 0; list-style: none; max-height: min(320px, 100dvh - 220px); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
[role=option] { gap: 11px; padding: 8px 11px 8px 9px; border-radius: 9px; cursor: pointer; }
[role=option].highlighted { background: var(--surface-hover); }
[role=option][aria-selected=true] { color: var(--primary-strong); }
[role=option][aria-selected=true].highlighted { background: #eff0ff; }
.kind { flex: none; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px; }
.indigo { color: #5551ce; background: #e7e8ff; }
.teal { color: #097968; background: #ddf6ee; }
.blue { color: #126eb2; background: #e3f1ff; }
.amber { color: #a85811; background: #fff0d7; }
.slate { color: #62728c; background: #ecf0f6; }
.summary { flex: 1; min-width: 0; display: grid; gap: 2px; }
strong { overflow: hidden; text-overflow: ellipsis; font-size: 13.5px; font-weight: 600; }
.no-match { display: grid; justify-items: center; gap: 8px; padding: 26px 0; font-size: 13px; color: var(--text-muted); }
.key-hints { gap: 16px; margin: 8px -8px 0; padding: 9px 15px; background: var(--surface-soft); border-top: 1px solid var(--border); }
.key-hints span { gap: 4px; }
kbd { border: 1px solid var(--border-strong); border-radius: 4px; padding: 1px 4px; background: white; font: 11px var(--font-sans); }
.remote-link {
  display: inline-flex; align-items: center; gap: 5px; padding: 3px 6px; border: none; border-radius: 6px;
  font: 550 12px var(--font-sans); color: var(--primary-strong); background: none; cursor: pointer;
}
.remote-link:hover { background: var(--surface-hover); }
</style>
