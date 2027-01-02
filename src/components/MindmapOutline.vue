<script setup lang="ts">
import { ChevronDown, ChevronRight, ListTree, X } from '@lucide/vue'
import { onMounted, ref, watch } from 'vue'
import type { MindmapNodeSummary } from '../utils/editMindmapNode'
import { isComposingKey } from '../utils/editorInteraction'
import { getOutlineAction } from '../utils/outlineNavigation'
const props = defineProps<{ nodes: MindmapNodeSummary[]; folded: Map<number, number>; disabled: boolean; selected: number | null; trigger?: HTMLButtonElement }>()
const emit = defineEmits<{ locate: [id: string]; toggle: [id: string]; close: [] }>()
const tree = ref<HTMLElement | null>(null)
const focused = ref(props.selected ?? 0)
function focusRow(index: number) {
  const row = tree.value?.children[index] as HTMLElement | undefined
  row?.focus({ preventScroll: true })
  row?.scrollIntoView({ block: 'nearest' })
}
onMounted(() => {
  if (props.trigger === document.activeElement) focusRow(focused.value)
})
watch([() => props.nodes, () => props.selected], ([nodes, selected]) => {
  focused.value = nodes[selected ?? focused.value]?.index ?? 0
})
function close() {
  emit('close')
  props.trigger?.focus({ preventScroll: true })
}
function activate(index: number, toggle = false) {
  if (props.disabled) return
  focusRow(index)
  if (toggle) emit('toggle', `node_${index}`)
  else emit('locate', `node_${index}`)
}
function navigate(event: KeyboardEvent, index: number) {
  if (props.disabled || isComposingKey(event)) return
  const action = getOutlineAction(props.nodes, index, event.key, props.folded.has(index))
  if (!action && event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  activate(action?.index ?? index, action?.kind === 'toggle')
}
</script>

<template>
  <aside class="mindmap-outline" aria-label="脑图大纲" @keydown.esc.capture.prevent.stop="close">
    <header><strong><ListTree :size="16" aria-hidden="true" />脑图大纲</strong><button type="button" aria-label="关闭大纲" @click="close" title="关闭大纲"><X :size="16" /></button></header>
    <p>↑ ↓ 选择 · ← → 折叠 / 展开</p>
    <div ref="tree" role="tree" aria-label="当前展开的节点层级" :aria-busy="disabled">
      <div v-for="node in nodes" :key="node.index" role="treeitem" :data-index="node.index"
        :tabindex="node.index === focused ? 0 : -1" :aria-level="node.depth + 1"
        :aria-label="node.label" :aria-selected="selected === node.index" :aria-disabled="disabled"
        :aria-expanded="folded.has(node.index) ? false : node.subtreeSize > 1 ? true : undefined"
        :style="{ '--depth': node.depth }"
        @focus="focused = node.index" @click="activate(node.index)" @keydown="navigate($event, node.index)">
        <button v-if="node.subtreeSize > 1 || folded.has(node.index)" type="button" tabindex="-1"
          :aria-label="`${folded.has(node.index) ? '展开' : '折叠'} ${node.label}`" :disabled="disabled"
          @click.stop="activate(node.index, true)" @keydown.stop><ChevronRight v-if="folded.has(node.index)" :size="15" /><ChevronDown v-else :size="15" /></button>
        <span v-else class="leaf-dot" aria-hidden="true">·</span>
        <span class="node-label">{{ node.label }}<small v-if="folded.has(node.index)">{{ folded.get(node.index) }} 项</small></span>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.mindmap-outline { min-width: 0; flex: 0 0 clamp(178px, 28%, 240px); min-height: 0; display: flex; flex-direction: column; border-right: var(--line); background: var(--surface-soft); color: var(--text-secondary); }
[role=tree] { overflow: auto; }
header { display: flex; justify-content: space-between; align-items: center; padding: 8px 10px 8px 12px; }
p { margin: 0; padding: 0 12px 10px; color: var(--text-faint); font-size: 11px; line-height: 1.5; }
button, .leaf-dot { flex: none; display: grid; place-items: center; width: 26px; height: 26px; }
button { border: 0; border-radius: 6px; padding: 0; background: transparent; color: inherit; cursor: pointer; }
[role='treeitem'] {
  display: flex; align-items: center; gap: 3px; padding: 4px 8px; margin: 2px 5px;
  border-radius: 7px; font: 13px/1.45 var(--font-sans); cursor: pointer;
  /* Keep sibling labels readable even when many levels are expanded. */
  padding-left: min(calc(6px + 11px * var(--depth)), calc(23px + 3px * var(--depth)), 31%);
}
[role='treeitem']:hover, [role='treeitem'][aria-selected='true'] { background: #eeedff; color: #5145bd; }
[role='treeitem']:focus-visible { outline: 2px solid #6366f1; outline-offset: -2px; }
[role='treeitem'][aria-disabled='true'] { opacity: .6; cursor: progress; }
strong { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; }
button:hover { background: #e4e6f6; color: var(--primary-strong); }
.leaf-dot { font-size: 18px; color: #8791a8; }
.node-label { white-space: pre-wrap; overflow-wrap: anywhere; }
small { display: inline-block; margin-left: 5px; white-space: nowrap; color: var(--text-faint); }
</style>
