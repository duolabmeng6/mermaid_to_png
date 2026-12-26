<script setup lang="ts">
import { computed, inject, onMounted, ref } from 'vue'
import { Check, ChevronRight, FileText, Link2, Link2Off, Search, X } from '@lucide/vue'
import { workDocumentsKey } from '../composables/useWorkDocuments'
import { diagramRef, linkAnchor, linkTarget, type DocumentLink } from '../utils/documentLinks'
import { extractMermaidBlocks } from '../utils/extractMermaidBlocks'

const props = defineProps<{ node: string; diagram: number; view: string; previous?: DocumentLink }>()
const emit = defineEmits<{ close: []; saved: [message: string] }>()
const documents = inject(workDocumentsKey)!
const doc = documents.active.value!
const source = doc.code
const charts = extractMermaidBlocks(source)
const anchor = linkAnchor(props.view, props.node)
const dialog = ref<HTMLDialogElement>()
const query = ref('')
const busy = ref(false)
const error = ref('')
const current = computed(() => props.previous && linkTarget(documents.findDocument(props.previous.target),props.previous))
const selected = ref(current.value ? props.previous!.target : '')
const page = ref(current.value?.index ?? -1)
const target = computed(() => documents.findDocument(selected.value))
const pages = computed(() => {
  if (!target.value) return []
  const blocks = extractMermaidBlocks(target.value.code)
  return blocks.map((block,i) => ({
    index: i, ref: diagramRef(blocks,i), title: block.title || '第 ' + (i+1) + ' 张图',
    code: block.code.split('\n',3).join(' ').slice(0,110),
  })).filter(b => target.value?.id !== doc.id || b.index !== props.diagram)
})
const choices = computed(() => {
  const q = query.value.trim().toLowerCase()
  return documents.library.value.documents.filter(d => (d.id !== doc.id || charts.length > 1)
    && d.code.trim() && (!q || d.title.toLowerCase().includes(q)))
    .sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))
})
const note = computed(() => {
  if (documents.temporary.value) return '浏览器禁止本地存储，无法保存关联。'
  if (!anchor) return '这个名称在同一路径出现多次，先为节点改一个独特名称再关联。'
  if (props.previous && !current.value) return '目标已移除或图表位置不明确。可从回收站恢复文档，也可重新选择。'
  return ''
})
function choose(id: string) {
  selected.value = id
  page.value = pages.value.length === 1 ? pages.value[0].index : -1
  error.value = ''
}
function search() {
  if (!choices.value.some(item => item.id === selected.value)) choose('')
}
const pick = computed(() => pages.value.find(item => item.index === page.value))
async function save(remove = false) {
  if (busy.value || !anchor || (!remove && !pick.value)) return
  busy.value = true
  const link = remove ? undefined : {
    id: props.previous?.id ?? crypto.randomUUID(), ...anchor, diagram: diagramRef(charts,props.diagram),
    target: selected.value, page: pick.value!.ref,
  }
  const title = target.value?.title
  const ok = await documents.updateLink(doc.id,source,props.previous,link)
  busy.value = false
  if (ok) emit('saved', remove ? '已解除关联，目标文档保留。' : '已关联「' + title + '」，选中节点即可打开。')
  else error.value = '保存失败，请检查文档或图表是否已变更，再重新打开。'
}
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" aria-labelledby="document-link-title" @keydown.stop @close="emit('close')" @cancel="busy && $event.preventDefault()">
    <header>
      <Link2 :size="20" /><h2 id="document-link-title">{{ previous ? '管理文档关联' : '关联文档' }}</h2>
      <button type="button" aria-label="关闭文档关联" :disabled="busy" @click="dialog?.close()"><X :size="18"/></button>
    </header>
    <p class="summary">从 <strong>{{ anchor?.label || node }}</strong> 打开一张子流程图。关联仅保存在此浏览器，不随 WebDAV 或导出文件同步。</p>
    <p v-if="note" class="notice">{{ note }}</p>
    <div class="picker">
      <section>
        <label><Search :size="16" /><input v-model="query" type="search" autofocus placeholder="搜索本地文档" aria-label="搜索关联文档" @input="search" /></label>
        <div class="list" aria-label="本地文档">
          <button v-for="item in choices" :key="item.id" type="button" :aria-pressed="selected === item.id"
            :title="item.title" @click="choose(item.id)">
            <FileText :size="17"/><span>{{ item.title }}<small>{{ item.id === doc.id ? '本文档' : new Date(item.updatedAt).toLocaleString('zh-CN') }}</small></span>
            <ChevronRight :size="15"/>
          </button>
          <p v-if="!choices.length">{{ query.trim() ? '没有匹配的本地文档。' : '还没有其他图表，先新建或导入一份文档。' }}</p>
        </div>
      </section>
      <section>
        <div class="name">选择目标图表</div>
        <div class="list">
          <p v-if="!target">选择左侧的文档，多图文档可指定打开哪一张图。</p>
          <p v-else-if="!pages.length">没有其他可打开的图表。</p>
          <button v-for="item in pages" :key="item.index" type="button" :aria-pressed="item.index === page" @click="page = item.index">
            <span>{{ item.title }}<small>{{ item.code }}</small></span><Check v-if="item.index === page" :size="16" />
          </button>
        </div>
      </section>
    </div>
    <p v-if="error" class="notice" role="alert">{{ error }}</p>
    <footer>
      <button v-if="previous" type="button" class="button unlink" :disabled="busy" @click="save(true)"><Link2Off :size="15"/>解除关联</button>
      <button type="button" class="button button--secondary" :disabled="busy" @click="dialog?.close()">取消</button>
      <button type="button" class="button button--primary" :disabled="!pick || !anchor || busy || documents.temporary.value" @click="save()">
        <Link2 :size="15" />保存关联
      </button>
    </footer>
  </dialog>
</template>

<style scoped>
dialog { width: min(720px,92vw); max-height: 92dvh; border-radius: 17px; padding: 0; color: var(--text-primary); border: var(--line);
  box-shadow: 0 14px 60px #14244c35; font-size: 14px; white-space: normal; }
dialog::backdrop { background: #111f435c; }
header, footer, .picker, label, .list button { display: flex; gap: 9px; align-items: center; }
header { padding: 20px 24px 0; color: var(--primary-strong); }
h2 { margin: 0 auto 0 0; font-size: 18px; color: var(--text-primary); }
header button { border: 0; background: none; color: var(--text-secondary); border-radius: 8px; padding: 6px; }
p { margin: 10px 24px 17px; color: var(--text-secondary); line-height: 1.65; overflow-wrap: anywhere; }
strong { color: var(--text-primary); }
.notice { color: #9f4316; background: #fff7ed; padding: 8px 12px; border-radius: 9px; }
.picker { margin: 0 24px 20px; align-items: stretch; border: var(--line); border-radius: 13px; overflow: hidden; gap: 0; }
section { min-width: 0; width: 50%; padding: 12px; display: flex; flex-direction: column; gap: 9px; }
section + section { border-left: var(--line); background: #f9fafe; }
.name, label { height: 34px; padding: 0 10px; color: var(--text-secondary); line-height: 34px; font-weight: 600; }
label { border-radius: 8px; border: var(--line-strong); background: white; }
label:focus-within { border-color: var(--primary-strong); }
input { border: none; background: none; font: inherit; font-weight: 400; outline: 0; flex: 1; min-width: 0; }
.list { height: min(270px, 33vh); overflow: auto; }
.list p { font-size: 13px; margin: 14px; }
.list button { border: 1px solid transparent; background: transparent; color: var(--text-primary); text-align: left;
  border-radius: 9px; width: 100%; padding: 10px 11px; font: 600 14px var(--font-sans); margin-bottom: 3px; }
.list button:hover, header button:hover { background: var(--surface-hover); }
.list button[aria-pressed=true] { background: #eef0ff; border-color: #d0d5ff; color: var(--primary-strong); }
span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
small { display: block; margin-top: 4px; font-size: 12px; font-weight: 400; color: var(--text-secondary);
  overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
footer { justify-content: end; padding: 14px 24px; border-top: var(--line); }
.unlink { color: #b53e40; margin-right: auto; background: transparent; border: none; }
</style>
