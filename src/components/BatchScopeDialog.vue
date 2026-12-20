<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { FileArchive, Download, X } from '@lucide/vue'
import type { BatchItem } from '../utils/batchScope'

const props = defineProps<{ items: BatchItem[]; fenceLine?: number }>()
const emit = defineEmits<{ confirm: [sources: string[]]; cancel: []; locate: [] }>()
const modal = ref<HTMLDialogElement>()
const expanded = ref(props.items.map(item => item.expanded))
const revealed = computed(() => props.items.reduce((sum, item, i) =>
  sum + (expanded.value[i] ? (item.total ?? 0) - (item.count ?? 0) : 0), 0))
function download() {
  emit('confirm', props.items.map((item, i) => expanded.value[i] && item.full ? item.full : item.visible))
}
onMounted(() => modal.value?.showModal())
</script>

<template>
  <dialog class="batch-scope" ref="modal" aria-labelledby="zip-title" @cancel.prevent="emit('cancel')">
    <header>
      <FileArchive :size="21" />
      <h2 id="zip-title">确认 ZIP 导出范围</h2>
      <button type="button" aria-label="取消打包" @click="emit('cancel')"><X :size="19" /></button>
    </header>
    <p v-if="fenceLine" class="warning incomplete" role="alert">
      第 {{ fenceLine }} 行的 Mermaid 代码块未结束，未计入本次打包。<br />继续下载只包含下列 {{ items.length }} 张图。
    </p>
    <p v-else>共 {{ items.length }} 张 PNG。可逐张选择是否展开折叠分支，只影响本次打包。</p>
    <ul>
      <li v-for="(item, i) in items" :key="item.index">
        <span>{{ String(item.index + 1).padStart(2, '0') }}</span>
        <strong :title="item.title">{{ item.title }}</strong>
        <div class="choice" v-if="item.full && item.full !== item.visible" role="radiogroup" :aria-label="item.title + '的导出范围'">
          <label><input type="radio" v-model="expanded[i]" :name="'scope-' + i" :value="false" />
            当前视图 {{ item.count }} 个节点</label>
          <label><input type="radio" v-model="expanded[i]" :name="'scope-' + i" :value="true" />
            完整脑图 {{ item.total }} 个节点</label>
        </div>
        <small v-else-if="item.full === null">无法展开，仅导出当前 {{ item.count }} 个节点</small>
        <small v-else>{{ item.count === undefined ? '原图' : item.count + ' 个节点' }}</small>
      </li>
    </ul>
    <footer>
      <span role="status" :class="{ warning: revealed > 0 }">{{ revealed ? '将额外显示 ' + revealed + ' 个折叠节点' : '按当前可见内容导出' }}</span>
      <button v-if="fenceLine" type="button" class="primary" @click="emit('locate')">返回检查</button>
      <button v-else type="button" @click="emit('cancel')">取消</button>
      <button type="button" :class="{ primary: !fenceLine }" @click="download">
        <Download :size="16" />{{ fenceLine ? '仅导出这 ' + items.length + ' 张' : '下载 ZIP' }}
      </button>
    </footer>
  </dialog>
</template>

<style scoped>
dialog { width: min(680px, 94vw); padding: 0; border: 1px solid #d6deef; border-radius: 18px; color: #18233d; box-shadow: 0 20px 70px #13204135; font-size: 14px; }
header, footer, li, button, .choice, label { display: flex; align-items: center; gap: 10px; }
header { padding: 19px 24px 0; color: var(--primary-strong); }
h2 { font-size: 18px; flex: 1; margin: 0; color: #18233d; }
button { font: inherit; font-weight: 600; padding: 8px 14px; background: white; border: 1px solid #d7dff0; border-radius: 9px; color: #42516a; cursor: pointer; }
header button { border: 0; padding: 6px; }
button:hover { background: #f0f3fc; }
p { margin: 8px 24px 18px; color: #596781; }
ul { list-style: none; padding: 0; margin: 0 24px; max-height: 50dvh; overflow: auto; }
li { padding: 14px 0; border-top: 1px solid #e5eaf4; }
li span, small { font-size: 13px; color: #65728d; }
strong { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.choice { gap: 5px; border-radius: 10px; background: #f2f5fa; padding: 4px; }
label { cursor: pointer; padding: 7px 10px; border-radius: 7px; color: #56617a; gap: 6px; font-size: 13px; }
input { accent-color: var(--primary-strong); margin: 0; }
label:has(:checked) { color: var(--primary-strong); background: white; box-shadow: 0 1px 5px #15397120; font-weight: 600; }
footer { padding: 16px 24px; border-top: 1px solid #dfe4f2; }
footer span { flex: 1; color: #07735c; font-size: 13px; }
.warning { color: #a74c0b; }
.incomplete { margin-block: 16px; border-radius: 10px; padding: 12px 16px; line-height: 1.7; background: #fff7e9; }
button.primary { background: var(--primary-strong); color: white; border-color: transparent; }
button.primary:hover { background: #3c37be; }
</style>
