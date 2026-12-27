<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { searchHelp } from '../utils/helpSearch'
import { CircleHelp, ChevronDown, Keyboard } from '@lucide/vue'

const id = useId()
const native = Object.hasOwn(HTMLElement.prototype, 'popover')
const loaded = ref(false)
const guidesPanel = ref<HTMLDetailsElement>()
function showHelp() {
  loaded.value = true
  const guides = guidesPanel.value
  if (!guides) return
  guides.open = true
  if (!native) guides.parentElement?.closest('details')?.setAttribute('open', '')
  // Let the native trigger open and anchor the popover before moving focus.
  requestAnimationFrame(() => guides.querySelector('input')?.focus({ preventScroll: true }))
}
const query = ref('')
const guides: [string, string | string[], string?][] = [
  ['从零画报销审批，驳回后重新提交', [
    '首页点「画流程图」。已有文档时，点「新建文档」→「空白文档」→「创建并打开」→「画第一个节点」。',
    '输入「发起差旅报销」并回车。空白文档可先勾选「创建后只看画布」。点「下一步」添加「主管审批」。',
    '选中主管审批，点「添加判断」，输入「通过吗？」并回车。点菱形，再点「生成是/否」。',
    '双击「通过」改为「财务打款」，把「驳回」改为「驳回并说明原因」。在驳回这边用「下一步」依次添加「补充发票」和「重新提交」。',
    '点「重新提交」→「连接到…」。确认目标后点「虚线连回」。没有建议时，搜索主管审批并选择它。',
    '点「查看全图」核对箭头，再点「完成绘图」。这张图有 7 个节点、7 条连线。核对分支走向后可预览并导出 PNG。',
  ]],
  ['流程演练怎么走？如何回放和检查未走分支？', [
    '在流程图上方点「流程演练」。点「下一步」，遇到判断就选分支。也可用左右键前进、回退，用数字键选分支。',
    '试试先选驳回，补交后再选通过。点「保存情景」，起个名字。打开「情景」即可回放，或暂停后点「接着走」。',
    '打开「未走分支」，当前判断可直接接着走。选「从起点另走」可试其他路线，再点「返回原路线」继续原来的演练。「完成绘图」能定位走不到的节点和没有出口的循环。演练不会真的提交审批。',
  ]],
  ['怎样对比版本，或用 AI 只改选中的步骤？', [
    '点「版本 → 保存当前版本」。改完后再进「版本 → 对比图形」。步骤和连线分别计数，点数字可定位。从画布的保存状态点「查看版本」直接看图，右侧展示恢复后的效果。',
    '右键节点，选「AI 修改选中内容」。核对「查看发送内容」，再点「生成修改预览」。确认后点「应用选区修改」，可撤销。',
  ]],
  ['如何把 Excel 表格或截图变成流程图？', [
    '点「新建文档 → 表格转流程图 → 试用报销示例」。也可以粘贴「步骤、下一步、条件」三列，或选择 .xlsx、CSV 文件，核对推荐工作表和实际关系，再新建本地文档。',
    '打开「AI 助手 → 截图识别」。带可编辑源码的 PNG 可离线恢复。普通截图需配置视觉模型，请先遮住敏感内容，确认接收方再点「发送并识别」。条件被当成步骤时，可勾选建议项「改为箭头文字」。',
  ]],
  ['怎样分享离线演示，导出 Word 或 PPT？', [
    '点「分享与交付 → 交互 HTML」。同事用浏览器打开文件就能搜索、缩放和演练。退出演练可在同一页继续。勾选「包含可编辑源码」后，对方还能导回工坊继续编辑。',
    '选「SOP 文档」，核对流程图中的负责人、步骤和去向，下载 Word 或 Markdown。重新打开时可恢复本机草稿。选「PowerPoint」可导出一页幻灯片，流程图和脑图支持可编辑图形。',
  ]],
  ['如何新建子流程、关联文档并返回上级？', [
    '选中节点，点工具条的「子流程」，或右键选择「子流程与关联文档」。选择本地文档中的一张图，或点「新建子流程」。点击节点右上角的小箭头打开，点「返回上级」回到原位置。',
    '流程演练走到这个节点时，可点「演练子流程」。返回后仍停在上级原步骤。迁移关联和情景请用「导出全部文档」，WebDAV 不同步这些记录。',
  ]],
  ['如何用一行文字生成报销审批图？', '在空白文档粘贴下面的步骤，右侧自动预览，点「使用这张图」。无需 AI。', '提交申请 → 主管审批 → 财务打款'],
  ['怎样把周末计划变成脑图？', '粘贴下面的大纲，保留每一级的缩进，预览后点「使用这张图」。', '周末计划\n  周六\n    爬山\n  周日\n    采购'],
  ['怎样补一个审核分支？', '在审批步骤后点「添加判断」。想把当前步骤变成菱形，点「转为判断」。选中菱形可生成是/否，也可以用「自定义分支」填写条件，再新增步骤或连接已有步骤。'],
  ['驳回后怎么回到审批？', '选中「重新提交」，点「连接到…」。可以直接点击画布上的审批节点，也可以搜索名称。确认推荐的审批节点无误后，点「虚线连回」可画紫色返回线。手动连线后也可在连线「样式」中选择「返回 · 虚线」。'],
  ['分支漏了条件，怎么补？', '点「完成绘图」，找到对应的起点和终点，点「补充条件」或「修改条件」。也可以双击连线直接编辑。结构检查只能辅助查漏，审批规则还需自己核对。'],
  ['导出的 PNG 可以改吗？', '勾选「包含可编辑源码」，点「下载可编辑 PNG」。在「管理文档」点「导入单份文档」，选择原图。复制图片和截图不含源码。分享前请检查源码中的注释。'],
  ['换电脑后如何继续？', '在「管理文档」导出全部文档，保留子流程关联和演练情景。在另一台电脑选择「导入全部文档」。需要自动同步时，两台电脑连接同一个 WebDAV 文件夹。'],
  ['如何找回误删的内容？', '编辑后按 Ctrl 或 Cmd 加 Z。也可打开「版本」对比和恢复。整份文档被删时，请到「管理文档」的回收站查看。'],
  ['AI 助手要付费吗？', '手动画图和文字转换可离线使用。AI 助手需配置模型服务，费用由服务商决定。发送前请检查引用的内容。'],
]
const results = computed(() => searchHelp(guides, query.value))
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
  <button type="button" class="history-control" :popovertarget="native ? id : undefined" @click="showHelp"><CircleHelp :size="15" />帮助</button>
  <component :is="native ? 'div' : 'details'" class="shortcut-help">
    <button v-if="native" type="button" class="history-control" title="快捷键、新手教程与帮助中心" :popovertarget="id">
      <Keyboard :size="15" aria-hidden="true" />快捷键<ChevronDown :size="13" aria-hidden="true" />
    </button>
    <summary v-else class="history-control" @click="loaded = true" @keydown.esc="($event.currentTarget as HTMLElement).closest('details')?.removeAttribute('open')">快捷键</summary>
    <section :id="id" class="shortcut-help__panel" :popover="native ? 'auto' : undefined" aria-label="快捷键说明" @beforetoggle="loaded = true">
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
        <input v-model="query" type="search" aria-label="搜索帮助" placeholder="搜索报销、演练、Excel、子流程、导出…" />
        <p v-if="results.items.length && results.related.length" class="related" role="status">相关帮助 · {{ results.related.join('、').toUpperCase() }}</p>
        <details v-for="[question, answer, sample] in loaded ? results.items : []" :key="question">
          <summary>{{ question }}</summary>
          <ol v-if="Array.isArray(answer)">
            <li v-for="line in answer" :key="line">{{ line }}</li>
          </ol>
          <p v-else>{{ answer }}</p>
          <pre v-if="sample">{{ sample }}</pre>
        </details>
        <p v-if="!results.items.length">没有匹配的问题。试试「子流程」「导出 PPT」或「驳回」。</p>
      </details>
      <strong>画布与编辑器快捷键</strong>
      <dl v-if="loaded">
        <template v-for="[keys, action] in shortcuts" :key="keys"><dt><kbd>{{ keys }}</kbd></dt><dd>{{ action }}</dd></template>
      </dl>
    </section>
  </component>
</template>

<style scoped>
.related { font-size: 12px; margin: 6px 0; color: var(--primary-strong); }
.tutorial { margin-bottom:12px; padding:10px; border-radius:8px; background:#f2f4ff; line-height:1.7 }
.tutorial summary { color:var(--primary-strong); cursor:pointer; font-weight:600 }
.tutorial ol { padding-left:20px; margin-bottom:0 }
.guides input { width:100%; padding:7px; border:var(--line); border-radius:7px; margin-top:8px }
.guides details { padding:6px 0; white-space:normal }
.guides details summary { color:var(--text-primary) }
.guides details[open] { background: var(--surface); border-radius: 8px; padding: 10px; margin-block: 5px; }
.guides details[open] summary, .guides li::marker { color: var(--primary-strong); font-weight: 600; }
.guides li + li { margin-top: 6px; }
.guides p, .guides ol { color: var(--text-secondary); margin: 8px 0 0; font-size: 13px; }
.guides pre { background:white; padding:8px; border-radius:6px; white-space:pre-wrap; user-select:all }
.shortcut-help { position: relative; }
.shortcut-help__panel {
  width: 452px;
  max-height: 70dvh;
  padding: 16px;
  overflow: auto;
  color: var(--text-primary);
  border: var(--line-strong);
  border-radius: 12px;
  background: var(--surface);
  box-shadow: 0 12px 30px rgb(25 31 58 / 18%);
  font-size: 12px;
}
@supports not (position-area: block-end) {
  [popover] { inset: 56px 16px auto auto; margin: 0; }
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
kbd { display: inline-block; font: 500 11px var(--font-sans); color: var(--text-secondary); border: var(--line); border-bottom-width: 2px; background: var(--surface-soft); padding: 2px 6px; border-radius: 5px; }
dd { margin: 0; color: var(--text-secondary); }
</style>
