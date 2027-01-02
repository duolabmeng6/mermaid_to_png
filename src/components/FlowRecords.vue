<script setup lang="ts">
import { computed, inject, nextTick, ref, watch } from 'vue'
import { ArrowRight, Check, Play, Trash2 } from '@lucide/vue'
import { workDocumentsKey } from '../composables/useWorkDocuments'
import { extractMermaidBlocks } from '../utils/extractMermaidBlocks'
import type { FlowRun } from '../utils/flowRun'
import { coverage, recordScenario, replayScenario, reviseScenario, routeToBranch, scenarioStatus, type FlowScenario } from '../utils/flowScenario'
import { inspectRoutes } from '../utils/inspectRoutes'

const props = defineProps<{ owner: string; source: string; run: FlowRun; diagram: number; start: string; route: number[]; steps: string[] }>()
const emit = defineEmits<{
  rewind: [step: number]
  continue: [edge: number]
  detour: [path: number[]]
  show: [start: string, route: number[], play?: string]
  locate: [id: string]
}>()
const documents = inject(workDocumentsKey)!
const tab = ref<'history' | 'missing' | 'saved'>('history')
const history = ref<HTMLElement>()
const input = ref<HTMLInputElement>()
const saving = ref(false)
const title = ref('')
const pending = ref(false)
const opened = ref('')
const notice = ref('')
const deleting = ref('')
const error = ref('')
const name = (id: string) => props.run.labels.get(id) || id
const saved = computed(() => (documents.findDocument(props.owner)?.scenarios ?? []).filter(item => item.diagram === props.diagram)
  .map(item => {
    const path = replayScenario(props.run, item)
    return { item, path, state: scenarioStatus(props.run, item, path) }
  }))
const duplicate = computed(() => saved.value.find(({ item }) => item.name === title.value.trim())?.item)
function open(item: FlowScenario, route: number[], play = false) {
  opened.value = item.id
  emit('show', item.start, route, play ? item.name : undefined)
}
function saveCopy() {
  const base = title.value.trim().slice(0, 50)
  let n = 1
  do { title.value = base + ' 副本' + (n === 1 ? '' : ' ' + n); n++ } while (duplicate.value)
  nextTick(() => input.value?.select())
}
const stats = computed(() => coverage(props.run, [props.route, ...saved.value.flatMap(({ path }) => path ? [path] : [])]))
const unreachable = computed(() => new Set(inspectRoutes(props.run, props.start).unreachable))
function save() {
  tab.value = 'saved'
  const loaded = saved.value.find(({ item }) => item.id === opened.value)
  title.value = loaded?.path && loaded.item.start === props.start && loaded.path.length < props.route.length &&
    loaded.path.every((edge, i) => props.route[i] === edge) ? loaded.item.name : ''
  notice.value = ''
  saving.value = true
  deleting.value = ''
  error.value = ''
  nextTick(() => input.value?.focus())
}
defineExpose({ save, showHistory: () => { tab.value = 'history' } })
function tryBranch(i: number) {
  if (props.run.edges[i].from === props.steps.at(-1)) {
    emit('continue', i)
    tab.value = 'history'
    return
  }
  const path = routeToBranch(props.run, props.start, i)
  if (path) emit('detour', path)
}
async function update(action: 'save' | 'replace' | 'restore' | 'delete', item?: FlowScenario) {
  if (pending.value) return
  const doc = documents.findDocument(props.owner)
  if (!doc || extractMermaidBlocks(doc.code)[props.diagram]?.code !== props.source) {
    error.value = '文档已变更，请重新打开演练。'
    return
  }
  if (documents.temporary.value) {
    error.value = '浏览器禁止本地存储，暂时无法保存情景。'
    return
  }
  // Enter must never overwrite another recording. Replacement requires a separate click.
  const record = () => recordScenario(props.run, props.start, props.route, props.diagram, title.value)
  let change: FlowScenario | string
  if (action === 'save') {
    if (duplicate.value || !title.value.trim() || !props.route.length) return
    change = record()
  } else if (!item) return
  else if (action === 'delete') change = item.id
  else if (action === 'replace') {
    if (duplicate.value?.id !== item.id || !props.route.length) return
    change = reviseScenario(item, record())
    if (change.start === item.start && JSON.stringify(change.path) === JSON.stringify(item.path)) {
      error.value = '当前路径和已保存的情景相同。'
      return
    }
  } else {
    if (!item.previous) return
    change = reviseScenario(item, item.previous)
  }
  pending.value = true
  notice.value = ''
  const ok = await documents.updateScenario(doc.id, doc.code, change, item)
  pending.value = false
  if (!ok) {
    error.value = '未能更新情景，请检查本地空间或其他标签页的修改。'
    return
  }
  notice.value = action === 'restore' ? '已恢复上版，点「查看路径」可打开。' : action === 'replace' ? '情景已更新，可恢复上版。' : ''
  error.value = ''
  saving.value = false
  deleting.value = ''
}
watch(tab, () => {
  if (tab.value !== 'saved') {
    deleting.value = ''
    saving.value = false
    error.value = ''
    notice.value = ''
  }
})
watch([() => props.steps, tab], () => nextTick(() => {
  if (history.value) history.value.scrollTop = history.value.scrollHeight
}))
</script>

<template>
  <nav aria-label="演练详情">
    <button type="button" :aria-pressed="tab === 'history'" @click="tab = 'history'">演练记录</button>
    <button type="button" :aria-pressed="tab === 'missing'" @click="tab = 'missing'">未走分支 {{ stats.missed.length }}</button>
    <button type="button" :aria-pressed="tab === 'saved'" @click="tab = 'saved'">情景 {{ saved.length }}</button>
  </nav>
  <section v-if="tab === 'saved'">
    <form v-if="saving" @submit.prevent="update('save')" @keydown.stop @keydown.esc.prevent="saving = false">
      <input ref="input" v-model="title" maxlength="60" aria-label="情景名称" placeholder="例如，驳回后补交通过" @input="error = ''" />
      <p v-if="duplicate">已有同名情景。更新会保留上一版，也可以另取一个名字。</p>
      <div class="row">
        <button type="button" class="button button--secondary" :disabled="pending" @click="saving = false">取消</button>
        <template v-if="duplicate">
          <button type="button" class="button button--secondary" :disabled="pending" @click="saveCopy">另存新情景</button>
          <button type="button" class="button button--primary" :disabled="pending || !route.length" @click="update('replace', duplicate)">更新这条情景</button>
        </template>
        <button v-else type="submit" class="button button--primary" :disabled="pending || !title.trim() || !route.length">保存当前路径</button>
      </div>
    </form>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p>情景保存在本机，可随「导出全部文档」迁移。{{ !saved.length && !saving ? '走过一步后，点上方「保存情景」。' : '' }}</p>
    <div v-for="{ item, path, state } in saved" :key="item.id" class="saved">
      <strong>{{ item.name }}</strong>
      <small v-if="path" class="track" :class="{ ended: state === '已走完' }">
        {{ path.length + 1 }} 步 · {{ state }}<template v-if="state !== '已走完'"> · 停在「{{ name(run.edges[path[path.length - 1]].to) }}」</template>
      </small>
      <div v-if="deleting === item.id" class="row">删除此情景？
        <button type="button" :disabled="pending" @click="deleting = ''">取消</button>
        <button type="button" class="danger" :disabled="pending" @click="update('delete', item)">确认删除</button>
      </div>
      <div v-else class="row">
        <template v-if="path">
          <button type="button" @click="open(item, path, true)"><Play :size="13" />回放</button>
          <button type="button" @click="open(item, path)">查看路径</button>
        </template>
        <small v-else>原路径已变化，无法回放</small>
        <button v-if="item.previous" type="button" :disabled="pending" :title="'恢复上版 · ' + (item.previous.path.length + 1) + ' 步'" @click="update('restore', item)">恢复上版</button>
        <button type="button" class="danger" :aria-label="'删除情景 ' + item.name" @click="deleting = item.id"><Trash2 :size="14" /></button>
      </div>
    </div>
  </section>
  <section v-else-if="tab === 'missing'">
    <p v-if="!stats.total">这张图没有需要选择的分支。</p>
    <template v-else>
      <p>当前路径和已保存情景共走过 {{ stats.total - stats.missed.length }} / {{ stats.total }} 条分支。{{ stats.missed.length ? '可接着走当前分支，或从起点另走其他路线。' : '所有分支均已走过。' }}</p>
      <button v-for="i in stats.missed" :key="i" type="button" class="route"
        @click="unreachable.has(run.edges[i].from) || !start ? emit('locate', run.edges[i].from) : tryBranch(i)">
        <strong>{{ name(run.edges[i].from) }}</strong>
        <span>{{ run.edges[i].label || '未标注条件' }} <ArrowRight :size="13" /> {{ name(run.edges[i].to) }}</span>
        <small v-if="!start || unreachable.has(run.edges[i].from)">{{ !start ? '请先选起点' : '当前起点无法到达' }} · 定位</small>
        <small v-else-if="run.edges[i].from === steps.at(-1)" class="continue">接着走 · 保留前 {{ steps.length }} 步</small>
        <small v-else>{{ route.length ? '从起点另走 · 可返回原路线' : '从起点试走' }}</small>
      </button>
    </template>
  </section>
  <ol v-else ref="history">
    <li v-for="(id, j) in steps" :key="j" v-memo="[id, route[j]]">
      <button type="button" :aria-current="j === route.length ? 'step' : undefined" @click="emit('rewind', j); emit('locate', id)">
        <i><Check v-if="j < route.length" :size="12" /></i>
        <span>{{ name(id) }}<small v-if="j < route.length && run.edges[route[j]].label">已选择「{{ run.edges[route[j]].label }}」</small></span>
      </button>
    </li>
  </ol>
</template>

<style scoped>
nav { display: flex; padding: 8px 12px; gap: 4px; border-bottom: var(--line); }
button:not(.button) { border: 0; background: transparent; color: var(--text-secondary); font: 500 13px/1.5 var(--font-sans);
  padding: 6px 8px; border-radius: 7px; }
button:not(.button):hover { background: var(--surface-hover); }
.route small.continue { color: #047857; }
.route:hover { border-color: var(--primary); }
nav button { flex: 1; white-space: nowrap; }
nav button[aria-pressed=true] { color: #4338ca; background: #eef0ff; }
ol, section { flex: 1; overflow-y: auto; min-height: 0; list-style: none; margin: 0; padding: 10px 12px; }
section { padding-inline: 20px; }
li button { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; padding: 8px 10px;
  font: inherit; overflow-wrap: anywhere; }
li i { display: grid; place-items: center; flex: none; width: 18px; height: 18px; border-radius: 50%; background: #d1fae5; color: #047857; }
li small { display: block; margin-top: 3px; }
li button[aria-current] { color: var(--primary-strong); font-weight: 600; background: #f1f2ff; }
li button[aria-current] i { background: var(--primary); border: 4px solid #dbdcff; }
small, p { color: var(--text-muted); font-size: 12px; font-weight: 400; }
p { margin: 5px 0 10px; }
.saved, .route { display: grid; gap: 5px; width: 100%; padding: 10px; margin-bottom: 8px; border: var(--line); border-radius: 9px;
  text-align: left; color: var(--text-primary); overflow-wrap: anywhere; }
.row, .row button:not(.button), .route span { display: flex; align-items: center; gap: 6px; color: #4a4ccc; }
.row small { margin-right: auto; }
.row button.danger, [role=alert] { color: #b82942; }
button.danger { margin-left: auto; }
input { padding: 9px 10px; width: 100%; border: var(--line-strong); border-radius: 8px; font: inherit; color: var(--text-primary); }
.track { color: #975310; }
.track.ended, [role=status] { color: #047857; }
.row { flex-wrap: wrap; }
form .row { justify-content: flex-end; margin-top: 8px; }
</style>
