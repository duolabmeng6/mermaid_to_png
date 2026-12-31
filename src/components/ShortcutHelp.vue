<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { CircleHelp, ChevronDown, Keyboard } from '@lucide/vue'
import { useFloatingPanel } from '../composables/useFloatingPanel'

const { id, trigger, panel, open, close, popover } = useFloatingPanel('end')
const manual = shallowRef<typeof import('../data/help')>()
const failed = ref(false)
const guides = ref<HTMLDetailsElement>()
const help = ref(false)
const query = ref('')
watch(query, () => guides.value?.parentElement?.scrollTo(0, 0))
const results = computed(() => manual.value?.helpResults(query.value))
async function load() {
  if (manual.value) return
  failed.value = false
  try { manual.value = await import('../data/help') } catch { failed.value = true }
}

async function toggle(event: MouseEvent, guide: boolean) {
  if (open.value && help.value === guide) return close(true)
  trigger.value = event.currentTarget as HTMLButtonElement
  help.value = guide
  open.value = true
  void load()
  await nextTick()
  if (guide && guides.value) guides.value.open = true
  const target = guide ? guides.value?.querySelector('input') : panel.value?.querySelector<HTMLElement>('.shortcuts')
  target?.focus({ preventScroll: true })
}
function escape(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.target instanceof HTMLInputElement && query.value) query.value = ''
  else close(true)
}
</script>

<template>
  <button type="button" class="history-control" :aria-expanded="open && help" aria-haspopup="dialog"
    :aria-controls="trigger ? id : undefined" @click="toggle($event, true)"><CircleHelp :size="15" aria-hidden="true" />帮助</button>
  <button type="button" class="history-control" :aria-expanded="open && !help" aria-haspopup="dialog"
    :aria-controls="trigger ? id : undefined" @click="toggle($event, false)">
    <Keyboard :size="15" aria-hidden="true" />快捷键<ChevronDown :size="13" aria-hidden="true" />
  </button>
  <section v-if="trigger" ref="panel" :id="id" class="shortcut-help__panel" :hidden="!open" :popover="popover"
    role="dialog" :aria-label="help ? '帮助中心' : '快捷键说明'" @keydown.esc.stop.prevent="escape">
    <div v-show="help" class="help-articles">
      <details class="tutorial">
        <summary>新手教程 · 三步画一张图</summary>
        <ol>
          <li>点「新建文档」，选空白文档，创建后点「画第一个节点」，输入「提交申请」。</li>
          <li>点「＋ 下一步」，输入「主管审批」并回车。双击节点可以改名。</li>
          <li>点「导出 PNG」查看图片。要带到另一台电脑继续编辑，请勾选「包含可编辑源码」再下载。</li>
        </ol>
      </details>
      <details ref="guides" class="tutorial guides">
        <summary>帮助中心 · 常见问题与中文示例</summary>
        <label><input v-model="query" type="search" aria-label="搜索帮助" placeholder="搜索报销、演练、Excel、子流程、导出…" /></label>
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
    </div>
    <div v-if="!help" class="shortcuts" tabindex="-1">
      <strong>画布与编辑器快捷键</strong>
      <dl v-if="manual">
        <template v-for="[keys, action] in manual.shortcuts" :key="keys"><dt><kbd>{{ keys }}</kbd></dt><dd>{{ action }}</dd></template>
      </dl>
    </div>
    <button v-if="failed" type="button" @click="load">加载失败，点击重试</button>
    <p v-else-if="!manual" role="status">正在加载帮助…</p>
  </section>
</template>

<style scoped>
.help-articles { scroll-padding-top: 48px; }
.related { font-size: 12px; margin: 6px 0; color: var(--primary-strong); }
.tutorial { margin-bottom:12px; padding:10px; border-radius:8px; background:#f2f4ff; line-height:1.7 }
.tutorial summary { color:var(--primary-strong); cursor:pointer; font-weight:600 }
.tutorial ol { padding-left:20px; margin-bottom:0 }
.guides label { position: sticky; top: -16px; display: block; padding-block: 10px; background: #f2f4ff; z-index: 1; }
.guides input { width:100%; padding:7px; border:var(--line); border-radius:7px; background: white; }
.guides details { padding:6px 0; white-space:normal }
.guides details summary { color:var(--text-primary) }
.guides details[open] { background: var(--surface); border-radius: 8px; padding: 10px; margin-block: 5px; }
.guides details[open] summary, .guides li::marker { color: var(--primary-strong); font-weight: 600; }
.guides li + li { margin-top: 6px; }
.guides p, .guides ol { color: var(--text-secondary); margin: 8px 0 0; font-size: 13px; }
.guides pre { background:white; padding:8px; border-radius:6px; white-space:pre-wrap; user-select:all }
.history-control[aria-expanded=true] { color: var(--primary-strong); background: var(--surface-hover); }
.shortcut-help__panel {
  position: fixed; inset: auto; margin: 0; width: min(452px, 100vw - 20px);
  padding: 0; overflow: auto;
  color: var(--text-primary);
  border: var(--line-strong);
  border-radius: 12px;
  background: var(--surface);
  box-shadow: 0 12px 30px rgb(25 31 58 / 18%);
  font-size: 12px;
}
.shortcut-help__panel > div { max-height: min(80dvh, 680px); padding: 16px; overflow: auto; outline-offset: -3px; }
.shortcut-help__panel > :is(button, p) { margin: 12px; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 8px 14px; align-items: center; margin: 12px 0 0; }
kbd { display: inline-block; font: 500 11px/1.45 var(--font-sans); color: var(--text-secondary); border: var(--line); border-bottom-width: 2px; background: var(--surface-soft); padding: 2px 6px; border-radius: 5px; }
dd { margin: 0; color: var(--text-secondary); }
</style>
