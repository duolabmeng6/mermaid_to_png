<script setup lang="ts" generic="T extends DocumentContent">
import { computed, ref } from 'vue'
import { pairedFlows } from '../utils/flowChanges'
import { plainDiagram } from '../utils/plainDiagram'
import { syncPreview } from '../utils/syncPreview'
import type { DocumentContent } from '../utils/workDocuments'
import FlowComparison from './FlowComparison.vue'
import SourceCanvas from './SourceCanvas.vue'
import SourcePreview from './SourcePreview.vue'

const props = defineProps<{ docs: readonly [T, T]; titles?: [string, string]; canvas?: boolean }>()
const visual = ref(!!props.canvas)
const allImages = ref(false)
const pairs = computed(() => visual.value ? pairedFlows(props.docs[0].code, props.docs[1].code) : [])
const sides = computed(() => props.docs.map((doc, index) => {
  const other = props.docs[1 - index]
  const title = props.titles?.[index] ?? (index ? '历史' : '当前')
  const draft = visual.value && plainDiagram(doc.code)
  return { doc, other, title, label: title + '源码', draft,
    preview: syncPreview(doc.code, other.code, props.titles ? 'excerpt' : 'full') }
}))
</script>

<template>
  <div class="comparison" :class="{ history: !titles, versions: !!titles, showing: visual }">
    <div class="comparison-note" role="status">
      <slot name="note" :line="sides[0].preview.line" :visual="visual" />
      <button v-if="pairs.length" type="button" @click="allImages = !allImages">
        {{ allImages ? '标注图形差异' : '查看所有原图' }}
      </button>
      <button type="button" :aria-pressed="visual" @click="visual = !visual">
        {{ visual ? '返回源码对比' : '对比图形' }}
      </button>
    </div>
    <FlowComparison v-if="pairs.length && !allImages" :pairs="pairs" :settings="docs[0].settings" :after-settings="docs[1].settings"
      :before-title="titles?.[0]" :after-title="titles?.[1] ?? '恢复后'" />
    <template v-else>
      <section v-for="({ doc, other, title, label, draft, preview }, i) in sides" :key="label">
        <slot name="heading" :doc="doc" :other="other" :title="title" :index="i">
          <h3 v-if="draft">文字预览 · {{ i ? '恢复后仍为原文' : '原文未修改' }}</h3>
          <h3 v-else>{{ label }}{{ visual ? '预览 · 使用当前排版' : '' }}</h3>
        </slot>
        <SourceCanvas v-if="visual" :code="draft ? draft.code : doc.code" :settings="doc.settings" :label="label + '预览'" empty="此版本为空" />
        <SourcePreview v-else :preview="preview" :aria-label="label" />
        <small v-if="!visual && preview.clipped">仅展示节选，可下载完整文档。</small>
      </section>
    </template>
  </div>
</template>

<style scoped>
.comparison { display: grid; grid-template: auto minmax(0, 1fr) / repeat(2, minmax(0, 1fr)); gap: 12px; }
.comparison-note { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; }
.comparison-note :slotted(span) { color: var(--text-secondary); font-size: 12px; }
button { margin-left: auto; padding: 6px 10px; border: var(--line); border-radius: 8px; color: var(--primary-strong);
  background: #f2f3ff; cursor: pointer; font: 600 13px var(--font-sans); white-space: nowrap; }
button + button { margin-left: 0; }
button:hover { border-color: var(--primary); }
.visual { grid-column: 1 / -1; }
.history section { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 6px; }
h3 { margin: 0; font-size: 13px; font-weight: 600; }
section:last-child h3 { color: var(--primary-strong); }
pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; overflow: auto; }
.history pre { padding: 14px; min-height: 0; border: var(--line); border-radius: 10px; tab-size: 2; font: 13px/1.7 monospace; background: var(--surface-soft); }
.versions section { display: flex; flex-direction: column; padding: 14px; border-radius: 12px; border: var(--line); min-height: 0; }
.versions pre { background: var(--surface-soft); border-radius: 7px; margin-top: 10px; padding: 10px; font-size: 12px;
  flex: auto; min-height: 72px; max-height: clamp(120px, 29dvh, 265px); color: var(--text-secondary); }
.versions .canvas { flex: 1; margin-top: 10px; }
</style>
