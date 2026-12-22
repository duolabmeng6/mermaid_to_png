<script setup lang="ts">
import { useId } from 'vue'
import { ChevronDown, Keyboard } from '@lucide/vue'

const id = useId()
const native = Object.hasOwn(HTMLElement.prototype, 'popover')
const shortcuts = [
  ['双击节点', '在画布内编辑文字'],
  ['Tab', '创建下级节点并编辑，长按只创建一次'],
  ['Enter', '创建同级节点，脑图根节点创建下级'],
  ['命名时 Enter / Esc', '确认名称或取消新增节点'],
  ['Shift / Ctrl / Cmd + 点击', '多选或取消选择节点'],
  ['Cmd / Ctrl + 退格', '删除选中节点'],
  ['右键 / Shift + F10', '打开节点、连线或批量菜单'],
  ['Esc', '取消编辑、关闭菜单或取消连线'],
  ['Cmd / Ctrl + Z', '撤销，加按 Shift 可重做'],
  ['Cmd / Ctrl + S', '保存当前文档，已关联时同步到 WebDAV'],
  ['方向键 / PageUp / PageDown', '移动画布视图'],
  ['Ctrl + 滚轮', '围绕指针缩放画布'],
  ['排序模式', '拖到同级节点前方，脑图分支整体移动'],
  ['源码区 Tab / Shift + Tab', '缩进或反缩进选中的行'],
]
</script>

<template>
  <component :is="native ? 'div' : 'details'" class="shortcut-help">
    <button v-if="native" type="button" class="history-control" :popovertarget="id">
      <Keyboard :size="15" aria-hidden="true" />快捷键<ChevronDown :size="13" aria-hidden="true" />
    </button>
    <summary v-else class="history-control" @keydown.esc="($event.currentTarget as HTMLElement).closest('details')?.removeAttribute('open')">快捷键</summary>
    <section :id="id" class="shortcut-help__panel" :popover="native ? 'auto' : undefined" aria-label="快捷键说明">
      <details class="tutorial">
        <summary>新手教程 · 三步画一张图</summary>
        <ol>
          <li>点「新建文档」，选空白文档，创建后点「画第一个节点」，输入「提交申请」。</li>
          <li>点「＋ 下一步」，输入「主管审批」并回车。双击节点可以改名。</li>
          <li>点「导出 PNG」查看图片。要带到另一台电脑继续编辑，请勾选「包含可编辑源码」再下载。</li>
        </ol>
      </details>
      <strong>画布与编辑器快捷键</strong>
      <dl>
        <template v-for="[keys, action] in shortcuts" :key="keys"><dt><kbd>{{ keys }}</kbd></dt><dd>{{ action }}</dd></template>
      </dl>
    </section>
  </component>
</template>

<style scoped>
.tutorial { margin-bottom:12px; padding:10px; border-radius:8px; background:#f2f4ff; line-height:1.7 }
.tutorial summary { color:var(--primary-strong); cursor:pointer; font-weight:600 }
.tutorial ol { padding-left:20px; margin-bottom:0 }
.shortcut-help { position: relative; }
.shortcut-help__panel {
  width: 452px;
  max-height: 70dvh;
  padding: 16px;
  overflow: auto;
  color: var(--text-primary);
  border: 1px solid var(--border-strong);
  border-radius: 12px;
  background: var(--surface);
  box-shadow: 0 12px 30px rgb(25 31 58 / 18%);
  font-size: 12px;
}
@supports (position-area: block-end) {
  [popover] {
    position-area: block-end span-inline-start;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
    inset: auto;
    margin: 8px 0;
  }
}
details section { position: absolute; top: calc(100% + 8px); right: 0; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 10px 14px; align-items: center; margin: 12px 0 0; }
kbd { display: inline-block; font: 500 11px var(--font-sans); color: var(--text-secondary); border: 1px solid var(--border); border-bottom-width: 2px; background: var(--surface-soft); padding: 2px 6px; border-radius: 5px; }
dd { margin: 0; color: var(--text-secondary); }
</style>
