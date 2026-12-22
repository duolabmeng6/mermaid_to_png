<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { renderMermaidDiagram, type NodeSizing } from '../composables/useMermaidRenderer'
import type { MermaidTheme } from '../types/diagram'
import { createSvgBlob } from '../utils/exportDiagram'

type Direction = 'source' | 'horizontal' | 'vertical'
const props = defineProps<{ source: string; theme: MermaidTheme; sizing: NodeSizing; background: string; initial: string }>()
const emit = defineEmits<{ close: []; apply: [value: Direction] }>()
const dialog = ref<HTMLDialogElement>()
const directions: {id:Direction; name:string}[] = [
  { id:'source', name:'跟随代码' }, { id:'horizontal', name:'横版' }, { id:'vertical', name:'竖版' },
]
const chosen = ref(directions.find(d => d.id === props.initial)?.id ?? 'source')
const images = ref<Partial<Record<Direction,string>>>({})
const cancel = new AbortController()
watch(() => [props.source, props.theme, props.sizing, props.background], () => dialog.value?.close())
onMounted(async () => {
  dialog.value?.showModal()
  const signal = cancel.signal
  for (const {id} of directions) {
    if (signal.aborted) return
    try {
      const {svg} = await renderMermaidDiagram(props.source, props.theme, id, props.sizing, {priority:'thumbnail', signal})
      if (signal.aborted) return
      images.value[id] = URL.createObjectURL(createSvgBlob(svg,props.background))
    } catch {
      if (!signal.aborted) images.value[id] = ''
    }
  }
})
onBeforeUnmount(() => {
  cancel.abort()
  for (const url of Object.values(images.value)) if (url) URL.revokeObjectURL(url)
})
</script>

<template>
  <dialog ref="dialog" aria-label="比较排版方向" @close="emit('close')" @keydown.stop>
    <h3>比较排版方向</h3>
    <p>预览当前流程图。应用后会更新本文档的排版设置，源码保持不变。</p>
    <div class="directions">
      <button v-for="{id,name} in directions" :key="id" type="button" :aria-label="name"
        :aria-pressed="chosen === id" :disabled="!images[id]" @click="chosen = id">
        <img v-if="images[id]" :src="images[id]" alt="" />
        <span v-else>{{ images[id] === '' ? '暂时无法预览' : '正在排版…' }}</span>
        <strong>{{ name }}</strong>
      </button>
    </div>
    <footer>
      <button class="button button--secondary" type="button" @click="dialog?.close()">取消</button>
      <button class="button button--primary" type="button" :disabled="!images[chosen]"
        @click="emit('apply',chosen); dialog?.close()">应用方向</button>
    </footer>
  </dialog>
</template>

<style scoped>
dialog { width:min(980px,90vw); padding:24px; background:var(--surface); color:var(--text-primary); border:1px solid var(--border); border-radius:18px; box-shadow:0 20px 70px #19285938 }
dialog::backdrop { background:#17244a63; backdrop-filter:blur(3px) }
h3 { margin:0; font-size:18px }
p { margin:8px 0 20px; color:var(--text-secondary); font-size:13px }
.directions { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:14px }
.directions button { display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:min(42vh,360px) auto; align-items:center; gap:12px; padding:12px; cursor:pointer; border:1px solid var(--border-strong); border-radius:12px; background:white; color:var(--text-secondary) }
.directions button:enabled:hover:not([aria-pressed=true]) { border-color:#a6a7ed; background:#f8f9ff; color:var(--text-primary) }
.directions button[aria-pressed=true] { border-color:var(--primary-strong); color:var(--primary-strong); background:#f3f4ff; box-shadow:inset 0 0 0 1px currentColor }
img { width:100%; min-width:0; height:100%; object-fit:contain; border-radius:6px }
footer { display:flex; justify-content:flex-end; gap:10px; margin-top:20px; padding-top:16px; border-top:1px solid var(--border) }
footer .button {
  display:inline-flex; align-items:center; justify-content:center; min-width:84px; min-height:40px; padding:0 16px;
  border:1px solid var(--border-strong); border-radius:9px; font:600 13px/1 var(--font-sans); cursor:pointer;
  transition:background 150ms ease, border-color 150ms ease, box-shadow 150ms ease;
}
footer .button--secondary { color:var(--text-secondary); background:var(--surface) }
footer .button--secondary:hover:not(:disabled) { color:var(--text-primary); border-color:#c8c4ee; background:var(--surface-hover) }
footer .button--primary { color:white; border-color:transparent; background:var(--primary-strong); box-shadow:0 5px 13px rgb(86 84 218 / 20%) }
footer .button--primary:hover:not(:disabled) { background:#403ec3; box-shadow:0 7px 16px rgb(86 84 218 / 27%) }
footer .button:disabled { opacity:.46; cursor:not-allowed; box-shadow:none }
</style>
