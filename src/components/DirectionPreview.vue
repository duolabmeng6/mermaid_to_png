<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { usePreviewImages } from '../composables/usePreviewImages'
import type { DocumentSettings } from '../utils/workDocuments'

type Direction = 'source' | 'horizontal' | 'vertical'
const props = defineProps<Pick<DocumentSettings, 'theme' | 'background'> & {
  source: string; sizing: DocumentSettings['nodeSizing']; initial: string
}>()
const emit = defineEmits<{ close: []; apply: [value: Direction] }>()
const dialog = ref<HTMLDialogElement>()
function preview(id: Direction, name: string) {
  const { image, error } = usePreviewImages(() => props.source, () => ({
    theme: props.theme, background: props.background, nodeSizing: props.sizing, layout: id,
  }))
  return reactive({ id, name, image, error })
}
const directions = [preview('source', '跟随代码'), preview('horizontal', '横版'), preview('vertical', '竖版')]
const chosen = ref(directions.find(d => d.id === props.initial) ?? directions[0])
watch(() => [props.source, props.theme, props.sizing, props.background], () => dialog.value?.close())
</script>

<template>
  <dialog v-modal ref="dialog" aria-label="比较排版方向" @close="emit('close')" @keydown.stop>
    <h3>比较排版方向</h3>
    <p>预览当前流程图。应用后会更新本文档的排版设置，源码保持不变。</p>
    <div class="directions">
      <button v-for="option in directions" :key="option.id" type="button" :aria-label="option.name"
        :aria-pressed="chosen === option" :disabled="!option.image" @click="chosen = option">
        <img v-if="option.image" :src="option.image" alt="" />
        <span v-else>{{ option.error ? '暂时无法预览' : '正在排版…' }}</span>
        <strong>{{ option.name }}</strong>
      </button>
    </div>
    <footer>
      <button class="button button--secondary" type="button" @click="dialog?.close()">取消</button>
      <button class="button button--primary" type="button" :disabled="!chosen.image"
        @click="emit('apply', chosen.id); dialog?.close()">应用方向</button>
    </footer>
  </dialog>
</template>

<style scoped>
dialog { width:min(980px,90vw); padding:24px; background:var(--surface); color:var(--text-primary); border:var(--line); border-radius:18px; box-shadow:0 20px 70px #19285938 }
h3 { margin:0; font-size:18px }
p { margin:8px 0 20px; color:var(--text-secondary); font-size:13px }
.directions { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:14px }
.directions button { display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:min(42vh,360px) auto; align-items:center; gap:12px; padding:12px; cursor:pointer; border:var(--line-strong); border-radius:12px; background:white; color:var(--text-secondary) }
.directions button:enabled:hover:not([aria-pressed=true]) { border-color:#a6a7ed; background:#f8f9ff; color:var(--text-primary) }
.directions button[aria-pressed=true] { border-color:var(--primary-strong); color:var(--primary-strong); background:#f3f4ff; box-shadow:inset 0 0 0 1px currentColor }
img { width:100%; min-width:0; height:100%; object-fit:contain; border-radius:6px }
footer { display:flex; justify-content:flex-end; gap:10px; margin-top:20px; padding-top:16px; border-top:var(--line) }
footer .button {
  gap: normal; min-width: 84px; min-height: 40px; padding: 0 16px; font-weight: 600;
  transition: background 150ms ease, border-color 150ms ease, box-shadow 150ms ease;
}
footer .button--secondary, footer .button:disabled { box-shadow: none; }
footer .button--primary { border-color: transparent; background: var(--primary-strong); }
footer .button--primary:hover:enabled { background: #403ec3; }
</style>
