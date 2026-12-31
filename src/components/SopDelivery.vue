<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { Copy, Download, ListChecks } from '@lucide/vue'
import { useSopDraft } from '../composables/useSopDraft'
import { makeSop, sopHeadings, sopMarkdown } from '../utils/flowSop'
import { downloadBase } from '../utils/exportNames'
import { createPngBlob, saveBlob } from '../utils/exportDiagram'
import type { OfficeDiagram } from '../utils/officeDiagram'

const props = defineProps<{ chart: OfficeDiagram; source: string; title: string; page: number }>()
const emit = defineEmits<{ register: [save: () => Promise<boolean>] }>()
const { doc, draft, waiting, confirming, skipped, dirty, error, changed, restore, flush } =
  useSopDraft(makeSop(props.chart, props.title, props.source), props.page)
emit('register', () => flush())
const hasNotes = doc.steps.some(step => !!step.note)
const notes = ref(false)
const diagram = ref(false)
const working = ref(false)
const locked = computed(() => working.value || waiting.value || confirming.value)
async function discard() {
  working.value = true
  message.value = ''
  try { await flush(true) }
  finally { working.value = false }
}
const message = ref('')
const source = computed(() => sopMarkdown(doc, notes.value))
const manual = ref<HTMLTextAreaElement>()
const copyButton = ref<HTMLButtonElement>()
const fallback = ref(false)
const base = computed(() => downloadBase(doc.title, '流程', 200) + '-SOP')
function markdown() {
  saveBlob(new Blob([source.value], { type: 'text/markdown;charset=utf-8' }), base.value + '.md')
}
async function copy() {
  const content = source.value
  message.value = ''
  try {
    await navigator.clipboard.writeText(content)
    fallback.value = false
    if (content === source.value) message.value = '已复制 Markdown'
  } catch {
    fallback.value = true
    await nextTick()
    manual.value?.focus()
    manual.value?.select()
  }
}
async function word() {
  if (working.value) return
  working.value = true
  message.value = ''
  try {
    const { sopWord } = await import('../utils/sopWord')
    let figure
    if (diagram.value) {
      const { svg, width, height } = props.chart
      const { blob } = await createPngBlob(svg, Math.max(width, height) <= 2500 ? 2 : 1, 'transparent')
      figure = { width, height, bytes: new Uint8Array(await blob.arrayBuffer()) }
    }
    saveBlob(sopWord(doc, notes.value, figure), base.value + '.docx')
  } catch {
    message.value = diagram.value ? '附图失败，请取消附图重试或单独导出图片。' : '无法生成 Word 文件，请先下载 Markdown。'
  } finally { working.value = false }
}
</script>

<template>
  <section class="sop">
    <div class="draft" v-if="draft || dirty || error" role="status">
      <span v-if="error">本机草稿未保存。请先下载文件，检查空间或其他标签页的改动。</span>
      <span v-else-if="confirming">放弃填写内容并恢复默认值？</span>
      <span v-else-if="waiting">这张图有本机草稿。当前复制和下载不含草稿，恢复后可继续填写。</span>
      <span v-else>{{ dirty ? '正在保存草稿…' : '草稿已保存在此浏览器' }}<template v-if="skipped"> · {{ skipped }} 个步骤已更改或移除，未套用旧内容</template></span>
      <template v-if="confirming">
        <button type="button" :disabled="working" @click="confirming = false">取消</button>
        <button type="button" class="discard" :disabled="working" @click="discard">确认放弃</button>
      </template>
      <template v-else>
        <button type="button" :disabled="working" @click="confirming = true">放弃草稿</button>
        <button v-if="waiting" type="button" class="restore" :disabled="working" @click="message = ''; restore()">恢复草稿</button>
      </template>
    </div>
    <div class="editor" @input="message = ''; changed($event)">
      <aside>
        <strong><ListChecks :size="18" />标准操作流程</strong>
        <p>按流程生成执行表。可以直接在右侧填写每一步的负责人和操作说明。</p>
        <label>文档标题<input v-model="doc.title" :disabled="locked" maxlength="120" placeholder="标准操作流程" /></label>
        <label>适用范围与目的<textarea v-model="doc.purpose" :disabled="locked" rows="3" maxlength="1500" placeholder="例如，员工出差报销审批"></textarea></label>
        <label v-if="hasNotes" class="choice"><input v-model="notes" :disabled="working" type="checkbox" />附上节点备注</label>
        <label class="choice"><input v-model="diagram" :disabled="working" type="checkbox" />在 Word 末页附上流程图</label>
        <p>请核对预填角色。草稿保存在本机，不自动同步。换电脑可在「导出全部文档」勾选 SOP 草稿。资料链接不会导出。</p>
      </aside>
      <div class="preview">
        <article v-if="!fallback">
          <small>标准操作流程　/　SOP　·　{{ doc.steps.length }} 个步骤</small>
          <h3>{{ doc.title.trim() || '标准操作流程' }}</h3>
          <p v-if="doc.purpose.trim()">{{ doc.purpose }}</p>
          <div class="ends"><b>起点</b>{{ doc.start }}</div><div class="ends"><b>终点</b>{{ doc.end }}</div>
          <table>
            <thead><tr><th v-for="col in sopHeadings()" :key="col">{{ col }}</th></tr></thead>
            <tbody><tr v-for="(step, i) in doc.steps" :key="i">
              <td>{{ i + 1 }}</td><td>{{ step.label }}</td>
              <td><input v-model="step.owner" :disabled="locked" :aria-label="'第 ' + (i + 1) + ' 步负责人'" maxlength="80" placeholder="待填写" /></td>
              <td><textarea v-model="step.description" :disabled="locked" :aria-label="'第 ' + (i + 1) + ' 步操作说明'" maxlength="2000" rows="1" placeholder="添加说明"></textarea>
                <div v-if="notes && step.note" class="note">{{ step.note }}</div></td>
              <td>{{ step.outcomes.join('\n') || '流程结束' }}</td>
            </tr></tbody>
          </table>
          <div v-if="doc.warnings.length" class="warnings">
            <b>待核对</b><div v-for="(warning, i) in doc.warnings" :key="i">{{ warning }}</div>
          </div>
        </article>
        <template v-else>
          <button type="button" class="button button--secondary" @click="fallback = false; copyButton?.focus()">返回表格</button>
          <textarea ref="manual" readonly aria-label="手动复制 Markdown" :value="source" @focus="($event.target as HTMLTextAreaElement).select()"></textarea>
        </template>
      </div>
    </div>
    <footer>
      <span role="status">{{ message || (fallback ? '浏览器未允许自动复制，请在文本框中手动复制。' : '填写 SOP 不会修改流程图。') }}</span>
      <button ref="copyButton" class="button button--secondary" :disabled="working" @click="copy"><Copy :size="15" />复制 Markdown</button>
      <button class="button button--secondary" :disabled="working" @click="markdown">下载 Markdown</button>
      <button class="button button--primary" :disabled="working" @click="word"><Download :size="15" />{{ working ? '正在生成…' : '下载 Word' }}</button>
    </footer>
  </section>
</template>

<style scoped>
.sop, .editor { display: flex; flex: 1; min-height: 0; }
.sop { flex-direction: column; font-size: 13px; line-height: 1.65; }
.draft { display: flex; align-items: center; gap: 8px; padding: 9px 20px; background: #f1f3ff; border-bottom: var(--line); }
.draft span { flex: 1; }
.draft button { color: var(--text-secondary); font-weight: 600; border: none; border-radius: 8px; background: transparent; padding: 6px 12px; }
.draft button:hover { background: #e3e7ff; }
.draft .restore { color: white; background: var(--primary-strong); }
.draft .restore:hover { background: #3730a3; }
.draft .discard { color: #b91c1c; }
aside { width: 266px; padding: 20px; overflow: auto; flex: none; border-right: var(--line); }
strong, .choice, footer, .ends { display: flex; gap: 8px; align-items: center; }
strong, small, b, td:first-child { color: var(--primary-strong); font-weight: 650; }
small { font-size: 12px; }
strong { font-size: 15px; }
p, footer span { color: var(--text-secondary); white-space: pre-wrap; }
label { margin-top: 16px; display: grid; gap: 6px; font-weight: 600; }
input, textarea { font: 400 13px/1.6 var(--font-sans); border-radius: 7px; border: var(--line); padding: 7px 8px; width: 100%; min-width: 0; color: var(--text-primary); }
textarea { resize: vertical; }
input[type=checkbox] { margin: 0; width: 15px; height: 15px; accent-color: var(--primary-strong); }
.preview { flex: 1; min-width: 0; overflow: auto; background: #f4f6fb; padding: 16px; }
.preview > textarea { margin-top: 10px; min-height: 85%; }
article { background: white; border: var(--line); border-radius: 12px; padding: 22px; overflow-wrap: anywhere; }
h3 { margin: 4px 0 10px; font-size: 21px; }
.ends { margin: 2px 0; }
.ends b { flex: none; }
table { margin-top: 18px; width: 100%; table-layout: fixed; border-spacing: 0; }
th, td { text-align: left; padding: 8px 9px; }
th { background: #4842aa; color: white; }
th:first-child { width: 54px; border-radius: 7px 0 0; }
th:nth-child(2) { width: 19%; }
th:nth-child(3) { width: 15%; }
th:nth-child(4) { width: 27%; }
th:last-child { border-radius: 0 7px 0 0; }
td { white-space: pre-wrap; border-bottom: var(--line); }
tr:nth-child(even) td { background: #f6f8fe; }
td:nth-child(2) { font-weight: 600; }
td :is(input,textarea) { padding: 5px; vertical-align: middle; }
td textarea { field-sizing: content; max-height: 160px; min-height: 34px; }
.note { color: #5d6882; margin-top: 4px; }
.warnings { background: #fff6ec; color: #934410; padding: 10px; border-radius: 9px; margin-top: 12px; }
.warnings b { color: inherit; }
footer { border-top: var(--line); padding: 14px 20px; }
footer span { flex: 1; }
</style>
