<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import { ArrowLeft, ArrowRight, BookmarkPlus, CornerDownRight, ChevronRight, CirclePlay, Flag, Maximize2, Minimize2, RotateCcw, X } from '@lucide/vue'
import { useSubflowRun, type RunPage } from '../composables/useSubflowRun'
import { flowchartStructure } from '../utils/editFlowchartNode'
import { createRun, traceRun } from '../utils/flowRun'
import FlowRecords from './FlowRecords.vue'
import FlowCanvas from './FlowCanvas.vue'

const props = defineProps<RunPage>()
defineEmits<{ close: [complete: boolean] }>()
const nested = !!props.parents?.length
const dialog = ref<HTMLDialogElement>()
const records = ref<InstanceType<typeof FlowRecords>>()
const replay = shallowRef<{ name: string; path: number[] }>()
const original = shallowRef<{ start: string; route: number[] }>()
const paused = ref(false)
const canvas = ref<InstanceType<typeof FlowCanvas>>()
const expanded = ref(false)
const run = createRun(flowchartStructure(props.source))
const error = ref(run.error)
const start = ref(run.starts.length === 1 ? run.starts[0] : '')
const route = ref<number[]>([])
const steps = computed(() => traceRun(run, start.value, route.value) ?? [])
const current = computed(() => steps.value.at(-1))
const { owner, linked, child, finished, failure, loading, enter, leave } = useSubflowRun(props,current,steps)
const options = computed(() => run.outgoing.get(current.value ?? '') ?? [])
const complete = computed(() => current.value && !options.value.length)
const name = (id: string) => run.labels.get(id) || id
const target = (i: number) => run.edges[i].to
const condition = (i: number) => run.edges[i].label.trim()
const nodes = computed(() => {
  const marks = new Map<string, string>()
  for (const id of steps.value) marks.set(id, 'done')
  for (const id of current.value ? options.value.map(target) : run.starts) marks.set(id, 'option')
  if (current.value) marks.set(current.value, 'current')
  return marks
})
const links = computed(() => {
  const marks = new Map<number, string>()
  for (const i of route.value) marks.set(i, 'done')
  for (const i of options.value) if (marks.get(i) !== 'done') marks.set(i, 'option')
  return marks
})

function showPath(id: string, path: number[], play?: string) {
  original.value = undefined
  replay.value = play ? { name: play, path } : undefined
  paused.value = false
  start.value = id
  route.value = play ? [] : path.slice()
  records.value?.showHistory()
  nextTick(() => canvas.value?.focusNode(current.value))
}
function detour(path: number[]) {
  const before = original.value ?? (route.value.length ? { start: start.value, route: route.value } : undefined)
  showPath(start.value, path)
  original.value = before
}
function rewind(step: number) {
  replay.value = undefined
  route.value.splice(step)
}
watch([replay, paused, () => route.value.length], ([record, stopped, step], _, cleanup) => {
  if (!record || stopped) return
  if (step >= record.path.length) {
    replay.value = undefined
    return
  }
  const timer = window.setTimeout(() => route.value.push(record.path[step]), 1100)
  cleanup(() => window.clearTimeout(timer))
})

function visitNode(id: string) {
  if (!current.value && run.starts.includes(id)) start.value = id
  else {
    const matches = options.value.filter(i => target(i) === id)
    if (matches.length === 1) choose(matches[0])
  }
}
function choose(i: number) {
  if (!options.value.includes(i)) return
  replay.value = undefined
  route.value.push(i)
}
function back() {
  replay.value = undefined
  if (route.value.length) route.value.pop()
  else if (run.starts.length > 1) start.value = ''
}
function reset() {
  original.value = undefined
  replay.value = undefined
  records.value?.showHistory()
  route.value = []
  start.value = run.starts.length === 1 ? run.starts[0] : ''
  canvas.value?.focusNode(start.value)
}
function key(event: KeyboardEvent) {
  // A native dialog cancel can become non-cancelable after repeated dismissals.
  // Consume Escape here before it reaches the dialog, including key auto-repeat.
  if (event.key === 'Escape' && (expanded.value || event.repeat)) {
    event.preventDefault()
    expanded.value = false
    return
  }
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || error.value) return
  if (event.key === 'ArrowLeft') back()
  else if (event.key === 'ArrowRight' && options.value.length === 1) choose(options.value[0])
  else if (/^[1-9]$/.test(event.key) && options.value.length > 1) choose(options.value[Number(event.key) - 1])
  else return
  event.preventDefault()
}
function cancel(event: Event) {
  if (!expanded.value) return
  event.preventDefault()
  expanded.value = false
}
onMounted(() => dialog.value?.showModal())
watch(steps, () => nextTick(() => {
  // A decision replaces the Next button. Keep number and arrow keys inside
  // this modal even after the browser drops focus from the removed button.
  if (!dialog.value?.contains(document.activeElement)) dialog.value?.focus({ preventScroll: true })
}))
</script>

<template>
  <dialog ref="dialog" :class="{ expanded }" :aria-label="nested ? '子流程演练' : '流程演练'" @keydown.stop="key" @cancel="cancel" @close="$emit('close',!!complete && !error)">
    <header>
      <span class="icon"><CirclePlay :size="20" /></span>
      <h2>{{ nested ? '子流程演练' : '流程演练' }}</h2><span class="title">{{ title }}</span>
      <button type="button" class="button button--secondary" :disabled="!!error || !route.length || !!replay" @click="records?.save()">
        <BookmarkPlus :size="15" />保存情景
      </button>
      <button type="button" class="button button--secondary" :disabled="!!error" @click="reset"><RotateCcw :size="15" />重新演练</button>
      <button type="button" class="button button--secondary" @click="expanded = !expanded">
        <Minimize2 v-if="expanded" :size="15" /><Maximize2 v-else :size="15" />{{ expanded ? '退出全屏' : '全屏演练' }}
      </button>
      <button type="button" class="button close" :aria-label="nested ? '退出子流程' : '退出演练'" :title="nested ? '返回上级演练（Esc）' : '退出演练（Esc）'" @click="dialog?.close()"><X :size="19" /></button>
    </header>
    <div v-if="error" class="error" role="alert">
      {{ error }}
      <button type="button" class="button button--primary" @click="dialog?.close()">{{ nested ? '返回上级演练' : '返回画布' }}</button>
    </div>
    <div v-else class="main">
      <div class="left">
        <FlowCanvas ref="canvas" :image="image" :graph="run" :nodes="nodes" :links="links" :current="current" default-mark="muted" follow
          @mismatch="error = '有部分节点或连线无法与源码一一对应，请检查当前图表后再试。'" @node="visitNode" @link="choose" />
        <div class="legend">
          <span><i></i>当前</span><span><i></i>已走过</span><span><i></i>可选择</span>
          <small>拖动画布 · 滚轮缩放</small>
        </div>
      </div>
      <aside>
        <div v-if="!current" class="starts">
          <h3>从哪一步开始？</h3>
          <p>请选择起点，也可以点击画布上蓝色的节点。</p>
          <button v-for="id in run.starts" :key="id" class="choice" type="button" @click="visitNode(id)">
            <strong>{{ name(id) }}</strong><small>{{ id }}</small><ChevronRight :size="15" />
          </button>
        </div>
        <div v-else class="step" :class="{ complete }">
          <div aria-live="polite" aria-atomic="true">
            <div class="counter">
              <Flag v-if="complete" :size="15" />
              {{ complete ? '演练完成' : '当前步骤' }} · 第 {{ steps.length }} 步
            </div>
            <h3>{{ name(current) }}</h3>
          </div>
          <template v-if="linked && !replay">
            <button v-if="linked.target" type="button" class="subflow" :disabled="loading" @click="enter">
              <CornerDownRight :size="16" />
              <span>{{ loading ? '正在打开…' : finished ? '已走完 · 再次演练' : '演练子流程' }}</span>
              <strong>{{ linked.target.title }}</strong><ChevronRight :size="15" />
            </button>
            <p v-else class="info">{{ linked.reason }}</p>
            <p v-if="failure" role="alert">{{ failure }}</p>
          </template>
          <p v-if="complete">已走到终点。可以退回之前的步骤，试试其他分支。</p>
          <p v-else-if="options.length > 1">请选择一个分支</p>
          <div v-if="options.length > 1" class="choices">
            <button v-for="(i, j) in options" :key="i" type="button" class="choice" @click="choose(i)">
              <kbd v-if="j < 9">{{ j + 1 }}</kbd><strong>{{ condition(i) || '分支 ' + (j + 1) }}</strong>
              <ArrowRight :size="14" /><span>{{ name(target(i)) }}</span>
            </button>
          </div>
          <p v-else-if="options.length">待执行　{{ condition(options[0]) ? condition(options[0]) + ' → ' : '' }}{{ name(target(options[0])) }}</p>
        </div>
        <button v-if="original" class="return-route" type="button" @click="showPath(original.start, original.route)">
          <ArrowLeft :size="15" /> 返回原路线 · 第 {{ original.route.length + 1 }} 步
        </button>
        <FlowRecords ref="records" :owner="owner" :source="source" :run="run" :diagram="diagram" :start="start" :route="route" :steps="steps"
          @continue="choose" @detour="detour" @rewind="rewind" @locate="canvas?.focusNode($event)" @show="showPath" />
        <footer v-if="replay" class="playing">
          <span>{{ replay.name }} · {{ route.length + 1 }} / {{ replay.path.length + 1 }}</span>
          <button type="button" class="button button--secondary" @click="paused = !paused">{{ paused ? '继续回放' : '暂停回放' }}</button>
          <button type="button" class="button button--primary" @click="replay = undefined">接着走</button>
        </footer>
        <footer v-else-if="current">
            <button type="button" class="button button--secondary" :disabled="!route.length && run.starts.length === 1"
              title="上一步（←）" @click="back"><ArrowLeft :size="15" />上一步</button>
            <button v-if="complete" type="button" class="button button--primary" @click="dialog?.close()">{{ nested ? '返回上级演练' : '返回画布' }}</button>
            <button v-else-if="options.length === 1" type="button" class="button button--primary" autofocus
              title="下一步（→）" @click="choose(options[0])">下一步<ArrowRight :size="15" /></button>
            <button v-else type="button" class="button button--secondary" @click="canvas?.focusNode(current)">定位当前步骤</button>
        </footer>
      </aside>
    </div>
  </dialog>
  <FlowRun v-if="child" v-bind="child" @close="leave" />
</template>

<style scoped>
dialog { width: min(1320px, 94vw); height: min(860px, 91dvh); max-width: 100vw; max-height: 100dvh; padding: 0;
  color: var(--text-primary); background: var(--surface); border: var(--line); border-radius: 18px;
  box-shadow: 0 22px 90px #17254c40; font: 14px/1.5 var(--font-sans); overflow: hidden; }
dialog[open] { display: flex; flex-direction: column; }
.expanded { width: 100vw; height: 100dvh; border: none; border-radius: 0; }
header, footer, .legend, .legend span, .choice, .counter { display: flex; align-items: center; gap: 9px; }
header { padding: 14px 20px; border-bottom: var(--line); }
h2, h3, p { margin: 0; }
h2 { font-size: 17px; }
.icon { color: var(--primary-strong); background: #eeefff; border-radius: 11px; width: 36px; height: 36px; display: grid; place-items: center; }
.title { margin: 0 auto 0 6px; border-left: var(--line-strong); padding-left: 14px; color: var(--text-muted);
  min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.close { background: transparent; color: var(--text-secondary); padding: 0 6px; }
.close:hover { background: var(--surface-hover); }
.main { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr clamp(330px, 29vw, 420px); }
.left { display: grid; grid-template-rows: 1fr 46px; min-height: 0; min-width: 0; }
.legend { padding: 0 20px; font-size: 12px; gap: 18px; color: var(--text-secondary); border-top: var(--line); }
small { color: var(--text-muted); font-size: 12px; font-weight: 400; }
.legend small { margin-left: auto; }
.legend i { width: 9px; height: 9px; border-radius: 50%; background: #5345ee; }
.legend span:nth-child(2) i { background: #059669; }
.legend span:nth-child(3) i { background: #467ddc; }
aside { display: flex; flex-direction: column; min-height: 0; border-left: var(--line); overflow-wrap: anywhere; }
.starts { padding: 22px; max-height: 49%; overflow: auto; }
.step { max-height: 53%; overflow: auto; padding: 21px; border-bottom: var(--line); background: linear-gradient(145deg,#f2f3ff,white 80%); }
.counter { font-size: 13px; font-weight: 600; color: var(--primary-strong); }
.complete { background: linear-gradient(145deg,#e7faf3,white); }
.complete .counter { color: #047857; }
h3 { margin: 6px 0; font-size: 21px; }
p { font-size: 13px; color: var(--text-secondary); }
.choice { margin-top: 9px; width: 100%; padding: 12px; text-align: left; background: white; border: var(--line-strong);
  color: var(--text-secondary); font: inherit; cursor: pointer; border-radius: 11px; overflow-wrap: anywhere; }
.choice svg, kbd { flex: none; }
.choice:hover, .choice:focus-visible { border-color: #9293ef; background: #f3f4ff; }
.choice strong { color: var(--text-primary); }
kbd { display: grid; place-items: center; width: 23px; height: 23px; font: 600 12px var(--font-sans); background: #eeefff; color: var(--primary-strong); border-radius: 6px; }
footer { padding: 16px 20px; border-top: var(--line); }
footer .button { flex: 1; min-height: 38px; }
.playing span { flex: 1 1 100px; min-width: 0; color: var(--primary-strong); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.playing .button { flex: 0 0 auto; }
.error { display: grid; place-content: center; justify-items: center; text-align: center; gap: 20px; flex: 1; }
.return-route { display: flex; gap: 6px; align-items: center; justify-content: center; padding: 9px; margin: 0;
  font: 600 13px var(--font-sans); cursor: pointer; color: var(--primary-strong); background: #f3f4ff; border: 0; border-bottom: var(--line); }
.return-route:hover { background: #e6e9ff; }
.subflow { display: flex; align-items: center; width: 100%; padding: 10px 12px; margin: 10px 0; gap: 7px; border: 1px solid #d7d7ff;
  background: white; color: var(--primary-strong); border-radius: 10px; font: 600 13px var(--font-sans); }
.subflow:hover { background: #f4f4ff; }
.subflow strong { font-weight: 500; color: var(--text-secondary); flex: 1; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.info { color: var(--primary-strong); margin: 10px 0; }
[role=alert] { color: #a73f1b; }
</style>
