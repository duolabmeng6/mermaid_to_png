<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import FlowComparison from './FlowComparison.vue'
import type { DocumentSettings } from '../utils/workDocuments'
import { pairedFlows } from '../utils/flowChanges'
import { Diff, X } from '@lucide/vue'
import { compareDiagrams, type prepareProposal } from '../utils/aiComparison'

const props = defineProps<{
  current: string; settings: DocumentSettings; proposal: ReturnType<typeof prepareProposal>; stale: boolean; busy: boolean
}>()
const emit = defineEmits<{ close: []; apply: [newDocument: boolean] }>()
const dialog = ref<HTMLDialogElement>()
const diff = computed(() => compareDiagrams(props.current, props.proposal.source))
const pairs = computed(() => pairedFlows(diff.value.before, diff.value.after))
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" class="comparison" :class="{ graphic: pairs.length }" aria-label="对比当前图" @close="emit('close')">
    <header><Diff :size="18" />对比当前图
      <button type="button" aria-label="关闭方案对比" @click="dialog?.close()"><X :size="18" /></button>
    </header>
    <section>
      <div v-if="proposal.total || proposal.styleCount || proposal.custom.length" class="assets" :class="{ risk: proposal.loss }">
        <strong>{{ proposal.loss ? '替换会移除部分信息，建议另存为新文档' : '替换时会沿用本机信息' }}</strong>
        <p v-if="proposal.total">节点备注与链接　保留 {{ proposal.kept }} / {{ proposal.total }} 个节点</p>
        <p v-if="proposal.styleCount">工坊节点样式　保留 {{ proposal.styles }} / {{ proposal.styleCount }} 个节点</p>
        <p v-if="proposal.custom.length">{{ proposal.custom.length }} 条手写样式或链接指令已改变或移除</p>
      </div>
      <FlowComparison v-if="pairs.length" :pairs="pairs" :settings="settings" after-title="替换后" />
      <p v-if="diff.partial" class="hint">部分内容需要核对源码。下方仅列出能识别的变化。</p>
      <p v-if="!diff.groups.length" class="hint">未发现节点和连线变化，可展开源码检查方向、样式和其他修改。</p>
      <div v-for="group in diff.groups" :key="group.title" class="group" :class="group.kind">
        <strong>{{ group.title }} <b>{{ group.items.length }}</b></strong>
        <ul><li v-for="(item, i) in group.items.slice(0, 40)" :key="i">{{ item }}</li></ul>
        <small v-if="group.items.length > 40">仅显示前 40 项，所有内容见源码。</small>
      </div>
      <details :open="!diff.groups.length">
        <summary>查看两份源码（隐藏工坊备注与资料链接）</summary>
        <div class="sources">
          <div><strong>当前图</strong><pre tabindex="0">{{ diff.before }}</pre></div>
          <div><strong>替换后</strong><pre tabindex="0">{{ diff.after }}</pre></div>
        </div>
      </details>
    </section>
    <footer>
      <span v-if="stale">原稿已变化，请另存或重新生成。</span>
      <button type="button" @click="dialog?.close()">返回</button>
      <button type="button" :disabled="busy" :class="{ primary: proposal.loss || stale }" @click="emit('apply', true)">另存为新文档</button>
      <button v-if="!stale" type="button" :disabled="busy" :class="proposal.loss ? 'danger' : 'primary'" @click="emit('apply', false)">
        {{ proposal.loss ? '仍然替换' : '确认替换' }}
      </button>
    </footer>
  </dialog>
</template>

<style scoped>
.comparison { padding: 0; width: min(740px, 92vw); color: var(--text-primary); font: 13px/1.6 var(--font-sans); }
.comparison.graphic { width: min(1080px, 92vw); }
.visual { height: clamp(290px, 49dvh, 490px); margin: 8px 0; }
.comparison[open] { display: flex; flex-direction: column; max-height: min(760px, 86dvh); }
header, footer { display: flex; align-items: center; gap: 9px; padding: 14px 20px; }
header { border-bottom: var(--line); font-size: 16px; font-weight: 650; }
header button { margin-left: auto; border: 0; display: grid; padding: 5px; }
section { overflow: auto; overscroll-behavior: contain; padding: 8px 22px; overflow-wrap: anywhere; }
button { cursor: pointer; background: white; color: var(--text-secondary); border: var(--line-strong); border-radius: 8px; padding: 7px 14px; font: inherit; font-weight: 600; }
button:disabled { opacity: .6; }
button:hover:enabled { background: var(--surface-soft); }
.assets { padding: 11px 15px; margin: 10px 0; border-radius: 10px; color: #08745c; background: #eefaf5; }
.assets.risk { background: #fff7ed; color: #97430f; }
p { margin: 4px 0; }
.hint, small { color: var(--text-muted); }
.hint { padding-block: 8px; }
.group { display: grid; grid-template-columns: 114px minmax(0, 1fr); padding: 11px 0; border-bottom: var(--line); }
.group strong { color: var(--primary-strong); }
.added strong { color: #08745c; }
.removed strong, .danger { color: #ae3045; }
b { margin-left: 5px; font-variant-numeric: tabular-nums; }
small { grid-column: 2; }
ul { list-style: none; margin: 0; padding: 0; }
li + li { margin-top: 5px; }
summary { padding: 12px 0; cursor: pointer; color: var(--primary-strong); }
.sources { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
pre { background: var(--surface-soft); padding: 10px; border-radius: 8px; font: 12px/1.7 monospace; max-height: 250px; overflow: auto; white-space: pre-wrap; }
footer { justify-content: flex-end; border-top: var(--line); }
footer span { margin-right: auto; color: #97430f; }
.primary { color: white; background: var(--primary-strong); border-color: transparent; }
.primary:hover:enabled { background: #413fc5; }
</style>
