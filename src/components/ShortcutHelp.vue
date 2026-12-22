<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { CircleHelp, ChevronDown, Keyboard } from '@lucide/vue'

const id = useId()
const native = Object.hasOwn(HTMLElement.prototype, 'popover')
const guidesPanel = ref<HTMLDetailsElement>()
function showHelp() {
  const guides = guidesPanel.value
  if (!guides) return
  guides.open = true
  if (native) document.getElementById(id)?.showPopover()
  else guides.parentElement?.closest('details')?.setAttribute('open', '')
  guides.querySelector('input')?.focus()
}
const query = ref('')
const guides = [
  ['报销审批怎么画？', '在空白文档粘贴下面的步骤，右侧自动预览，点「使用这张图」。无需 AI。', '提交申请 → 主管审批 → 财务打款'],
  ['怎样把周末计划变成脑图？', '粘贴下面的大纲，保留每一级的缩进，预览后点「使用这张图」。', '周末计划\n  周六\n    爬山\n  周日\n    采购'],
  ['怎样补一个审核分支？', '选中审批步骤，点「添加判断」。选中新菱形，点「生成是/否」，双击两个结果节点改名。也可以逐条添加「通过分支」「驳回分支」或「自定义分支」。'],
  ['驳回后怎么回到审批？', '选中驳回节点，点「下一步」添加「重新提交」。选中「重新提交」，点「连接到…」，再点原来的审批节点。要突出回路，把鼠标移到连线上，点「样式」，选择「返回 · 虚线」并应用外观。'],
  ['导出的 PNG 可以改吗？', '勾选「包含可编辑源码」并下载原文件。到「管理文档」点「导入单份文档」。普通截图不含源码。'],
  ['换电脑后如何继续？', '在「管理文档」导出全部文档，在另一台电脑导入。需要自动同步时，两台电脑连接同一个 WebDAV 文件夹。'],
  ['如何找回误删的内容？', '编辑后按 Ctrl 或 Cmd 加 Z。也可打开「版本」对比和恢复。整份文档被删时，请到「管理文档」的回收站查看。'],
  ['AI 助手要付费吗？', '手动画图和文字转换可离线使用。AI 助手需配置模型服务，费用由服务商决定。发送前请检查引用的内容。'],
]
const results = computed(() => guides.filter(row => row.join(' ').toLowerCase().includes(query.value.trim().toLowerCase())))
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
  <button type="button" class="history-control" @click="showHelp"><CircleHelp :size="15" />帮助</button>
  <component :is="native ? 'div' : 'details'" class="shortcut-help">
    <button v-if="native" type="button" class="history-control" title="快捷键、新手教程与帮助中心" :popovertarget="id">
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
      <details ref="guidesPanel" class="tutorial guides">
        <summary>帮助中心 · 常见问题与中文示例</summary>
        <input v-model="query" type="search" aria-label="搜索帮助" placeholder="搜索脑图、导出、同步…" />
        <details v-for="[question, answer, sample] in results" :key="question">
          <summary>{{ question }}</summary>
          <p>{{ answer }}</p><pre v-if="sample">{{ sample }}</pre>
        </details>
        <p v-if="!results.length">没有匹配的问题，请换个关键词。</p>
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
.guides input { width:100%; padding:7px; border:1px solid var(--border); border-radius:7px; margin-top:8px }
.guides details { padding:6px 0; white-space:normal }
.guides details summary { color:var(--text-primary) }
.guides pre { background:white; padding:8px; border-radius:6px; white-space:pre-wrap; user-select:all }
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
