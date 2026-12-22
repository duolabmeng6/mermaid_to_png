<script setup lang="ts">
import { FileDown, FileUp, Undo2, Redo2 } from '@lucide/vue'
import { computed, ref } from 'vue'
import { saveBlob } from '../utils/exportDiagram'
import { sourceEngine, sourceLook, appearanceLimits, type NodeSizing } from '../utils/diagramAppearance'
import { appearancePresets, matchAppearancePreset, parseAppearance, serializeAppearance } from '../data/appearancePresets'

const props = defineProps<{ modelValue: NodeSizing; mindmap: boolean; source: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: NodeSizing] }>()
const explicitLook = computed(() => sourceLook(props.source))
const explicitEngine = computed(() => sourceEngine(props.source))
function setLook(hand: boolean) {
  const settings = { ...props.modelValue }
  if (hand) settings.look = 'handDrawn'
  else delete settings.look
  message.value = ''
  commit(settings)
}
function setEngine(elk: boolean) {
  const settings = { ...props.modelValue }
  if (elk) settings.engine = 'elk'
  else delete settings.engine
  message.value = ''
  commit(settings)
}

const fileInput = ref<HTMLInputElement | null>(null)
const message = ref('')
const importing = ref(false)
const past = ref<NodeSizing[]>([])
const future = ref<NodeSizing[]>([])

function commit(settings: NodeSizing) {
  if (settings.look === props.modelValue.look && settings.engine === props.modelValue.engine && Object.keys(settings).every(key => settings[key as keyof NodeSizing] === props.modelValue[key as keyof NodeSizing])) return
  past.value.push({ ...props.modelValue })
  if (past.value.length > 50) past.value.shift()
  future.value = []
  emit('update:modelValue', { ...settings })
}

function undo() {
  const settings = past.value.pop()
  if (!settings) return
  future.value.push({ ...props.modelValue })
  emit('update:modelValue', settings)
  message.value = '已撤销上一次排版调整。'
}

function redo() {
  const settings = future.value.pop()
  if (!settings) return
  past.value.push({ ...props.modelValue })
  emit('update:modelValue', settings)
  message.value = '已重做排版调整。'
}
const presetId = computed(() => matchAppearancePreset(props.modelValue, props.mindmap))
const fields = computed(() => [
  { key: 'width' as const, label: '文字宽度', hint: '调宽可减少换行' },
  { key: 'padding' as const, label: '节点留白', hint: props.mindmap ? '框内及图外留白' : '文字与边框的距离' },
  { key: 'fontSize' as const, label: '字号', hint: '节点文字大小' },
  ...(!props.mindmap ? [
    { key: 'nodeSpacing' as const, label: '节点间距', hint: '同层节点之间' },
    { key: 'rankSpacing' as const, label: '层级间距', hint: '相邻层级之间' },
  ] : []),
])

function update(key: keyof NodeSizing, event: Event) {
  const input = event.target as HTMLInputElement
  if (!input.checkValidity()) { input.reportValidity(); return }
  message.value = ''
  commit({ ...props.modelValue, [key]: input.value === '' ? null : Number(input.value) })
}

function applyPreset(settings: NodeSizing) {
  message.value = ''
  commit({ ...settings, ...(props.modelValue.look && { look: props.modelValue.look }),
    ...(props.modelValue.engine && { engine: props.modelValue.engine }) })
}

function exportSettings() {
  const blob = new Blob([serializeAppearance(props.modelValue)], { type: 'application/json' })
  saveBlob(blob, '图表排版配置.json')
  message.value = '已导出排版配置；不包含图表内容、主题和 PNG 导出设置。'
}

async function importSettings(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  importing.value = true
  try {
    if (file.size > 16_384) throw new Error('配置文件过大，请选择导出的排版配置 JSON。')
    const settings = parseAppearance(await file.text())
    commit(settings)
    message.value = '已应用排版配置，图表内容保持不变。'
  } catch (error) {
    message.value = error instanceof SyntaxError ? '文件不是有效 JSON，请重新选择。' : error instanceof Error ? error.message : '读取配置失败。'
  } finally {
    importing.value = false
    input.value = ''
  }
}
</script>

<template>
  <section class="appearance-panel" aria-label="图片排版设置">
    <div v-if="!mindmap" class="appearance-presets" role="group" aria-label="流程图排版引擎">
      <span>排版引擎</span>
      <template v-if="explicitEngine">
        <span v-if="explicitEngine === 'dagre'">源码指定 dagre · 按新版标准兼容</span>
        <span v-else>由源码指定 · {{ explicitEngine }}，请在源码中修改</span>
      </template>
      <template v-else>
        <button type="button" :aria-pressed="!modelValue.engine" @click="setEngine(false)" aria-label="新版标准">日常绘图 · 新版标准</button>
        <button type="button" :aria-pressed="modelValue.engine === 'elk'" @click="setEngine(true)" aria-label="ELK">尝试减少交叉 · ELK</button>
        <span v-if="modelValue.engine === 'elk'">适合多分支流程，交叉数量取决于图的结构，新增节点可能重新排版。</span>
        <span v-else>速度快，适合日常流程图。</span>
      </template>
    </div>
    <div class="appearance-presets look" role="group" aria-label="流程图画风">
      <span>画风</span>
      <span v-if="mindmap">手绘仅适用于流程图，脑图保持原样。</span>
      <template v-else-if="explicitLook"><span>由源码指定 · {{ explicitLook === 'handDrawn' ? '手绘' : '标准' }}</span><slot /></template>
      <template v-else>
        <button type="button" :aria-pressed="!modelValue.look" @click="setLook(false)">标准</button>
        <button type="button" :aria-pressed="!!modelValue.look" @click="setLook(true)">手绘</button>
        <span>仅应用于本文档的流程图</span>
        <slot />
      </template>
    </div>
    <div class="appearance-presets" role="group" aria-label="排版方案">
      <button v-for="preset in appearancePresets" :key="preset.id" type="button"
        :aria-pressed="presetId === preset.id" :title="preset.description"
        :aria-label="preset.name" @click="applyPreset(preset.settings)">{{ preset.id === 'balanced' ? '舒展清晰' : preset.name }}</button>
      <div class="appearance-files">
        <button type="button" :disabled="!past.length" @click="undo"><Undo2 :size="14" aria-hidden="true" />撤销排版</button>
        <button type="button" :disabled="!future.length" @click="redo"><Redo2 :size="14" aria-hidden="true" />重做</button>
        <button type="button" @click="exportSettings"><FileDown :size="14" aria-hidden="true" />导出配置</button>
        <button type="button" :disabled="importing" @click="fileInput?.click()"><FileUp :size="14" aria-hidden="true" />{{ importing ? '读取中…' : '导入配置' }}</button>
        <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="importSettings" />
      </div>
    </div>
    <div class="appearance-fields">
      <label v-for="field in fields" :key="field.key" class="appearance-field">
        <span>{{ field.label }}</span>
        <span class="measure">
          <input type="number" :min="appearanceLimits[field.key][0]" :max="appearanceLimits[field.key][1]"
          step="1" placeholder="自动" :aria-label="`${field.label}（像素）`"
          :value="modelValue[field.key] ?? ''" @change="update(field.key, $event)" />
          <small aria-hidden="true">px</small>
        </span>
        <small>{{ field.hint }}</small>
      </label>
    </div>
    <p class="appearance-note">{{ presetId === 'custom' ? '自定义排版' : appearancePresets.find(p => p.id === presetId)?.description }} · 应用于全部图表。留空使用默认值，源码样式优先。</p>
    <p v-if="message" class="appearance-message" role="status">{{ message }}</p>
  </section>
</template>

<style scoped>
.look { margin-bottom: 8px; font-size: 12px; }
.appearance-panel { flex: 0 0 auto; max-height: 35dvh; overflow: auto; padding: 10px 12px; border-bottom: 1px solid var(--border); background: white; color: var(--text-secondary); }
.appearance-presets { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
button { display: inline-flex; align-items: center; gap: 5px; padding: 6px 8px; border: 1px solid transparent; border-radius: 7px; background: var(--surface); color: var(--text-secondary); font: 600 12px var(--font-sans); cursor: pointer; }
button:hover:enabled, button[aria-pressed='true'] { background: #eeedff; border-color: #a49ceb; color: #5145bd; }
button:focus-visible, input:focus-visible { outline: 2px solid #6366f1; outline-offset: 2px; }
button:disabled { opacity: .5; cursor: not-allowed; }
.appearance-files { display: flex; flex-wrap: wrap; gap: 2px; margin-left: auto; }
.appearance-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(104px, 1fr)); gap: 10px; margin-top: 9px; }
.appearance-field { display: grid; align-content: start; gap: 4px; font-size: 12px; font-weight: 650; }
.appearance-field input { box-sizing: border-box; width: 100%; min-width: 0; padding: 7px 24px 7px 8px; border: 1px solid var(--border-strong); border-radius: 7px; background: var(--surface); color: var(--text-primary); font: 500 13px var(--font-sans); }
.appearance-field small { font-size: 11px; font-weight: 400; color: var(--text-faint); line-height: 1.5; }
.appearance-note, .appearance-message { margin: 6px 0 0; font-size: 11px; line-height: 1.6; color: var(--text-faint); }
.appearance-message { color: var(--text-primary); }
.measure { position: relative; }
.measure small { position: absolute; right: 8px; top: 50%; transform: translateY(-50%); pointer-events: none; }
.appearance-presets > button { background: var(--surface-soft); }
.appearance-presets > button[aria-pressed=true] { background: #eeedff; }
.appearance-note { padding-top: 7px; border-top: 1px solid var(--border); }
</style>
