<script setup lang="ts">
import { computed, ref, shallowRef, useId } from 'vue'
import { CircleHelp, ChevronDown, Keyboard } from '@lucide/vue'

const id = useId()
const native = Object.hasOwn(HTMLElement.prototype, 'popover')
const manual = shallowRef<typeof import('../data/help')>()
const failed = ref(false)
async function load() {
  if (manual.value) return
  failed.value = false
  try { manual.value = await import('../data/help') } catch { failed.value = true }
}
const guidesPanel = ref<HTMLDetailsElement>()
function showHelp() {
  void load()
  const guides = guidesPanel.value
  if (!guides) return
  guides.open = true
  if (!native) guides.parentElement?.closest('details')?.setAttribute('open', '')
  // Let the native trigger open and anchor the popover before moving focus.
  requestAnimationFrame(() => guides.querySelector('input')?.focus({ preventScroll: true }))
}
const query = ref('')
const results = computed(() => manual.value?.helpResults(query.value))
</script>

<template>
  <button type="button" class="history-control" :popovertarget="native ? id : undefined" @click="showHelp"><CircleHelp :size="15" />帮助</button>
  <component :is="native ? 'div' : 'details'" class="shortcut-help">
    <button v-if="native" type="button" class="history-control" title="快捷键、新手教程与帮助中心" :popovertarget="id">
      <Keyboard :size="15" aria-hidden="true" />快捷键<ChevronDown :size="13" aria-hidden="true" />
    </button>
    <summary v-else class="history-control" @click="load" @keydown.esc="($event.currentTarget as HTMLElement).closest('details')?.removeAttribute('open')">快捷键</summary>
    <section :id="id" class="shortcut-help__panel" :popover="native ? 'auto' : undefined" aria-label="快捷键说明" @beforetoggle="load">
      <details class="tutorial">
        <summary>新手教程 · 三步画一张图</summary>
        <ol>
          <li>点「新建文档」，选空白文档，创建后点「画第一个节点」，输入「提交申请」。</li>
          <li>点「＋ 下一步」，输入「主管审批」并回车。双击节点可以改名。</li>
          <li>点「导出 PNG」查看图片。要带到另一台电脑继续编辑，请勾选「包含可编辑源码」再下载。</li>
        </ol>
      </details>
      <details ref="guidesPanel" class="tutorial guides">
        <summary>帮助中心 · 常见问题与中文示例</summary>
        <input v-model="query" type="search" aria-label="搜索帮助" placeholder="搜索报销、演练、Excel、子流程、导出…" />
        <p v-if="results?.items.length && results.related.length" class="related" role="status">相关帮助 · {{ results.related.join('、').toUpperCase() }}</p>
        <details v-for="[question, answer, sample] in results?.items" :key="question">
          <summary>{{ question }}</summary>
          <ol v-if="Array.isArray(answer)">
            <li v-for="line in answer" :key="line">{{ line }}</li>
          </ol>
          <p v-else>{{ answer }}</p>
          <pre v-if="sample">{{ sample }}</pre>
        </details>
        <p v-if="results && !results.items.length">没有匹配的问题。试试「子流程」「导出 PPT」或「驳回」。</p>
      </details>
      <strong>画布与编辑器快捷键</strong>
      <dl v-if="manual">
        <template v-for="[keys, action] in manual.shortcuts" :key="keys"><dt><kbd>{{ keys }}</kbd></dt><dd>{{ action }}</dd></template>
      </dl>
      <button v-else-if="failed" type="button" @click="load">加载失败，点击重试</button>
      <p v-else role="status">正在加载帮助…</p>
    </section>
  </component>
</template>

<style scoped>
.related { font-size: 12px; margin: 6px 0; color: var(--primary-strong); }
.tutorial { margin-bottom:12px; padding:10px; border-radius:8px; background:#f2f4ff; line-height:1.7 }
.tutorial summary { color:var(--primary-strong); cursor:pointer; font-weight:600 }
.tutorial ol { padding-left:20px; margin-bottom:0 }
.guides input { width:100%; padding:7px; border:var(--line); border-radius:7px; margin-top:8px }
.guides details { padding:6px 0; white-space:normal }
.guides details summary { color:var(--text-primary) }
.guides details[open] { background: var(--surface); border-radius: 8px; padding: 10px; margin-block: 5px; }
.guides details[open] summary, .guides li::marker { color: var(--primary-strong); font-weight: 600; }
.guides li + li { margin-top: 6px; }
.guides p, .guides ol { color: var(--text-secondary); margin: 8px 0 0; font-size: 13px; }
.guides pre { background:white; padding:8px; border-radius:6px; white-space:pre-wrap; user-select:all }
.shortcut-help { position: relative; }
.shortcut-help__panel {
  width: 452px;
  max-height: 70dvh;
  padding: 16px;
  overflow: auto;
  color: var(--text-primary);
  border: var(--line-strong);
  border-radius: 12px;
  background: var(--surface);
  box-shadow: 0 12px 30px rgb(25 31 58 / 18%);
  font-size: 12px;
}
@supports not (position-area: block-end) {
  [popover] { inset: 56px 16px auto auto; margin: 0; }
}
@supports (position-area: block-end) {
  [popover] {
    position-area: block-end span-inline-start;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
    inset: auto;
    margin: 8px 0;
  }
}
details section { position: absolute; top: calc(100% + 8px); right: 0; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 10px 14px; align-items: center; margin: 12px 0 0; }
kbd { display: inline-block; font: 500 11px var(--font-sans); color: var(--text-secondary); border: var(--line); border-bottom-width: 2px; background: var(--surface-soft); padding: 2px 6px; border-radius: 5px; }
dd { margin: 0; color: var(--text-secondary); }
</style>
