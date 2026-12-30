<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { FileUp, Table2, Workflow } from '@lucide/vue'
import { flowDocumentTitle } from '../utils/workDocuments'
import { columnWarning, maxTableLength, readFlowTable, tableFlow, type FlowColumns } from '../utils/tableFlow'
import { tableSop } from '../utils/tableSop'
import type { Workbook } from '../utils/workbook'
import DiagramIntake from './DiagramIntake.vue'
import StudioSelect from './StudioSelect.vue'

const props = defineProps<{ text?: string; file?: File }>()
defineEmits<{ close: []; created: [message: string] }>()
const example = '步骤\t下一步\t条件\n提交报销\t主管审批\n主管审批\t财务打款\t通过\n主管审批\t补充材料\t驳回\n补充材料\t主管审批\t重新提交'
const session = ref(0)
const raw = ref(props.text ?? '')
const picker = ref<HTMLInputElement>()
const loading = ref(false)
const workbook = shallowRef<Workbook>()
const sheet = ref(0)
const recommended = ref(-1)
const sheets = computed(() => workbook.value?.names.map((label, value) => ({ label, value })) ?? [])
function chooseSheet(index: number) {
  sheet.value = index
  reset('')
  try { reset(workbook.value!.read(index)) }
  catch (e) { fileError.value = (e as Error).message }
}
const fileError = ref('')
const mapping = ref<FlowColumns>()
const heading = ref<boolean>()
const parsed = computed(() => {
  if (!raw.value.trim()) return {}
  try { return { table: readFlowTable(raw.value) } }
  catch (e) { return { error: (e as Error).message } }
})
const table = computed(() => parsed.value.table)
const header = computed(() => heading.value ?? table.value?.header ?? false)
const fields = computed(() => mapping.value ?? table.value?.suggested)
const choices = computed(() => Array.from({ length: table.value?.width ?? 0 }, (_, i) => {
  const name = header.value && table.value?.rows[0][i]
  return { value: i, label: name ? (i + 1) + ' · ' + name : '第 ' + (i + 1) + ' 列' }
}))
const roles = { from: '步骤', to: '下一步', condition: '条件' } as const
const includeSop = ref(false)
const confirmed = ref(false)
const warning = computed(() => table.value && columnWarning(table.value, header.value, fields.value, workbook.value?.names[sheet.value]))
watch([table, fields, header, sheet, workbook], () => { confirmed.value = includeSop.value = false })
const needsCheck = computed(() => !confirmed.value && !!warning.value)
const sample = computed(() => {
  const columns = fields.value
  if (!columns || !table.value) return
  const rows = table.value.rows.slice(Number(header.value))
  const row = rows.find(r => r[columns.to] && r[columns.condition]) ?? rows.find(r => r[columns.to])
  if (!row) return
  const condition = row[columns.condition]
  return row[columns.from] + (condition ? ' ─ ' + condition + ' → ' : ' → ') + row[columns.to]
})
const result = computed(() => {
  if (!table.value || fileError.value || loading.value || needsCheck.value) return {}
  try { return { flow: tableFlow(table.value, header.value, fields.value) } }
  catch (e) { return { error: (e as Error).message } }
})
const flow = computed(() => result.value.flow)
const notes = computed(() => flow.value && header.value ? tableSop(table.value!.rows, fields.value!, flow.value.steps) : undefined)
const title = computed(() => flow.value ? flowDocumentTitle(flow.value.first) : '表格流程图')
function beforeEdit(event: InputEvent) {
  const area = event.target as HTMLTextAreaElement
  if (!area.selectionStart && area.selectionEnd === area.value.length) session.value++
}
function reset(text: string) {
  session.value++
  raw.value = text
  fileError.value = ''
  mapping.value = heading.value = undefined
}
watch(() => table.value?.width, () => { mapping.value = undefined })
async function read(file?: File) {
  if (!file || loading.value) return
  loading.value = true
  try {
    workbook.value = undefined
    if (/\.xlsx$/i.test(file.name)) {
      if (file.size > 8 * 1024 * 1024) throw new Error('工作簿超过 8 MiB，请只复制需要的单元格。')
      const { openWorkbook, recommendSheet } = await import('../utils/workbook')
      workbook.value = openWorkbook(new Uint8Array(await file.arrayBuffer()))
      const best = workbook.value.names.length > 1 && recommendSheet(workbook.value)
      recommended.value = best ? best.index : -1
      if (best) {
        sheet.value = best.index
        reset(best.text)
      } else chooseSheet(0)
      return
    }
    if (file.size > maxTableLength * 4) throw new Error('文件过大，请只复制流程相关的行和列。')
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    if (!text.trim()) throw new Error('表格文件为空。')
    reset(text)
  } catch (e) {
    fileError.value = e instanceof TypeError ? '请另存为 UTF-8 CSV，或从表格直接复制粘贴。' : (e as Error).message
  } finally {
    loading.value = false
    if (picker.value) picker.value.value = ''
  }
}
onMounted(() => read(props.file))
</script>

<template>
  <DiagramIntake heading="表格转流程图" :session="session" :source="flow?.code ?? ''" :title="title" :busy="loading" :sop="includeSop ? notes?.rows : undefined"
    :error="fileError || parsed.error || result.error" instruction="在本地转换 · 同名步骤自动合并，多条去向生成判断节点"
    @close="$emit('close')" @created="$emit('created', $event)">
    <template #icon><Table2 :size="21" /></template>
    <template #default="{ saving, confirming }">
      <div class="line">
        <strong>粘贴表格或选择 Excel 文件</strong>
        <input ref="picker" hidden type="file" accept=".xlsx,.csv,.tsv,.md,.txt" @change="read(picker?.files?.[0])" />
        <button type="button" :disabled="loading || saving" @click="picker?.click()"><FileUp :size="15" />选择文件</button>
      </div>
      <div v-if="workbook" class="line sheet">
        <span>{{ sheet === recommended ? '推荐工作表' : '工作表' }}</span>
        <StudioSelect label="选择工作表" :model-value="sheet" :options="sheets" :disabled="saving || loading" @update:model-value="chooseSheet" />
        <button type="button" :disabled="saving" @click="workbook = undefined; reset('')">移除文件</button>
      </div>
      <textarea v-model="raw" :disabled="loading || saving" :readonly="!!workbook" autofocus aria-label="表格内容" spellcheck="false" wrap="off"
        :placeholder="workbook ? '' : example" @beforeinput="beforeEdit" @input="fileError = ''" @drop.prevent="read($event.dataTransfer?.files[0])"></textarea>
      <div class="line">
        <label><input type="checkbox" :checked="header" :disabled="!table || saving" @change="heading = !header">首行是列名</label>
        <button v-if="workbook" type="button" :disabled="!raw || saving" @click="workbook = undefined">转为文字编辑</button>
        <button v-else-if="raw" type="button" :disabled="loading || saving" @click="reset('')">清空表格</button>
        <button v-else type="button" :disabled="loading" @click="reset(example)">试用报销示例</button>
      </div>
      <div class="columns">
        <div v-for="(label, key) in roles" :key="key">
          {{ label }}
          <StudioSelect :label="label + '列'" :model-value="fields?.[key] ?? null" :disabled="!fields || saving"
            :options="key === 'condition' ? [{ value: -1, label: '无条件列' }, ...choices] : choices"
            @update:model-value="mapping = { ...fields!, [key]: $event }" />
        </div>
      </div>
      <div v-if="needsCheck" class="check" role="status">
        <span>{{ warning }}</span>
        <button type="button" :disabled="saving" @click="confirmed = true">仍按当前列预览</button>
      </div>
      <div v-else-if="flow" class="count" role="status">
        <span class="sample" :title="sample">{{ sample }}</span>
        {{ flow.nodes }} 个节点 · {{ flow.edges }} 条连线{{ flow.duplicates ? ' · 已合并 ' + flow.duplicates + ' 行重复关系' : '' }}
      </div>
      <div v-if="notes?.error" class="check" role="status">{{ notes.error }}仍可单独生成图表。</div>
      <label v-else-if="notes?.rows">
        <input v-model="includeSop" type="checkbox" :disabled="saving || confirming">新建时将{{ notes.fields }}带入本机 SOP 草稿
      </label>
    </template>
    <template #empty>
      <Workflow :size="31" color="#6965df" />
      <strong>每行写一条从哪到哪的关系</strong>
      <div>同一审批有两种结果，就写两行。<br />将「下一步」写成之前的步骤即可返回。</div>
      <span>试试左侧的报销示例，或直接粘贴两到三列。</span>
    </template>
    <template #actions>
      <span v-if="workbook">仅读取可见行列。纵向合并的单元格按行展开。</span>
      <span v-else>支持 .xlsx、UTF-8 CSV、TSV 和 Markdown。只读已保存的值。</span>
      <button type="button" class="button button--secondary" @click="$emit('close')">取消</button>
    </template>
  </DiagramIntake>
</template>

<style scoped>
.line, .line button, label { display: flex; align-items: center; gap: 6px; }
.line { justify-content: space-between; min-height: 29px; }
.line button { color: var(--primary-strong); font-weight: 600; background: var(--surface-hover); padding: 6px 9px; border: 0; border-radius: 7px; }
.line button:enabled:hover { background: #eeeefe; }
.sheet .studio-select { flex: 1; min-width: 0; }
.sheet :deep(.select-trigger) { width: 100%; }
textarea { color: var(--text-primary); padding: 14px; border: var(--line-strong); border-radius: 10px; resize: none;
  flex: 1; min-height: 110px; font: 14px/1.9 ui-monospace, monospace; tab-size: 6.5em; }
textarea::placeholder { color: #79829b; }
label { cursor: pointer; }
input { width: 15px; height: 15px; margin: 0; accent-color: var(--primary-strong); }
.columns { display: grid; gap: 12px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.columns > div { display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px; color: var(--text-secondary); }
.columns :deep(.select-trigger) { width: 100%; }
.check { display: flex; align-items: center; gap: 10px; color: #8c4a10; background: #fff7e8; border-radius: 9px; padding: 9px 12px; line-height: 1.6; }
.check button { flex: none; padding: 6px 9px; border: 1px solid #efd5ab; border-radius: 7px; color: inherit; background: white; }
.sample { display: block; color: var(--text-primary); font-weight: 600; margin-bottom: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.count { color: #087457; background: #edf9f5; border-radius: 8px; padding: 10px 12px; }
strong { color: var(--text-primary); }
</style>
