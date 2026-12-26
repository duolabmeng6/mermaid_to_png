<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { Download, Presentation } from '@lucide/vue'
import { createPngBlob, saveBlob } from '../utils/exportDiagram'
import { downloadBase } from '../utils/exportNames'
import type { OfficeDiagram } from '../utils/officeDiagram'
import { slideDiagram, type SlideBox } from '../utils/slideDiagram'
import { slideLayout, talkingPoints, type SlideStyle } from '../utils/slideLayout'

const props = defineProps<{ title: string; chart: OfficeDiagram; source: string; background: string }>()
const drawing = (() => {
  try { return slideDiagram(props.chart, props.source) }
  catch { return null }
})()
const title = ref(props.title.slice(0,80))
const notes = ref(talkingPoints(props.chart))
const editable = ref(!!drawing)
const style = ref<SlideStyle>(drawing && props.chart.width/props.chart.height < 1.15 ? 'split' : 'title')
const layouts = [['split', '图文并排'], ['title','标题和图表'], ['plain','仅图表']] as const
const picture = URL.createObjectURL(new Blob([props.chart.svg], { type: 'image/svg+xml' }))
onBeforeUnmount(() => URL.revokeObjectURL(picture))
const slide = computed(() => slideLayout(props.chart, editable.value ? drawing : null, props.background, style.value, title.value, notes.value))
const tooLong = computed(() => style.value === 'split' && notes.value.trim().split('\n').length > 12)
const busy = ref(false)
const error = ref('')

function polygon(box: SlideBox) {
  const w = box.width, h = box.height
  if (box.figure === 'diamond') return [[w/2,0],[w,h/2],[w/2,h],[0,h/2]].join(' ')
  if (box.figure === 'hexagon') return [[w*.16,0],[w*.84,0],[w,h/2],[w*.84,h],[w*.16,h],[0,h/2]].join(' ')
  if (box.figure === 'parallelogram') return [[w*.2,0],[w,0],[w*.8,h],[0,h]].join(' ')
  return ''
}
async function download() {
  if (busy.value || tooLong.value) return
  busy.value = true
  error.value = ''
  const page = slide.value
  try {
    const { powerPoint } = await import('../utils/powerPoint')
    let png
    if (page.image) {
      const { width, height, svg } = props.chart
      const { blob } = await createPngBlob(svg, Math.max(width,height) <= 2500 ? 3 : 1, 'transparent')
      png = new Uint8Array(await blob.arrayBuffer())
    }
    saveBlob(powerPoint(page, png),downloadBase(style.value === 'plain' ? props.title : title.value, '流程汇报',200) + '.pptx')
  } catch {
    error.value = 'PPT 生成失败，请减少图中元素或单独导出图片。'
  } finally { busy.value = false }
}
</script>

<template>
  <section class="slides">
    <div class="content">
      <aside>
        <strong><Presentation :size="18" />PowerPoint 幻灯片</strong>
        <label v-if="drawing" class="switch">
          <input v-model="editable" type="checkbox" :disabled="busy" />可编辑图形
        </label>
        <p v-if="editable">节点、文字和连线可单独修改。复杂形状会简化，移动节点后请手动调整折线和回线。</p>
        <p v-else-if="drawing">按原图外观保存为高清图片。标题和汇报要点仍可编辑。</p>
        <p v-else>此图以高清图片放入幻灯片，标题和汇报要点可以编辑。标准流程图和脑图还可分别编辑节点。</p>
        <div class="name">版式</div>
        <div class="options" role="group" aria-label="幻灯片版式">
          <button v-for="[value,label] in layouts" :key="value" type="button"
            :disabled="busy" :aria-pressed="style === value" @click="style = value">{{ label }}</button>
        </div>
        <label v-if="style !== 'plain'">幻灯片标题<input v-model="title" :disabled="busy" maxlength="80" placeholder="图表概览" /></label>
        <label v-if="style === 'split'">汇报要点
          <textarea v-model="notes" :disabled="busy" rows="6" maxlength="240" placeholder="填写本页需要说明的内容"></textarea>
        </label>
        <p v-if="style === 'split'">可改写从图表中提取的要点。关闭窗口后清空本次填写的内容。</p>
      </aside>
      <div class="preview">
        <div>单页预览　·　16 ∶ 9<span>{{ editable ? slide.nodes.length+' 个节点　'+slide.links.length+' 条连线' : '高清图片' }}</span></div>
        <svg v-if="!tooLong" viewBox="0 0 1280 720" role="img" aria-label="幻灯片预览" :style="{ background:'#'+slide.background }">
          <defs>
            <marker id="ppt-arrow" markerWidth="5" markerHeight="5" refX="5" refY="2.5" orient="auto-start-reverse">
              <path d="M0 0 L5 2.5 L0 5Z" fill="context-stroke" />
            </marker>
          </defs>
          <image v-if="slide.image" :href="picture" v-bind="slide.image" />
          <rect v-for="(b,i) in slide.frames" :key="'frame-'+i" :x="b.x" :y="b.y" :width="b.width" :height="b.height"
            :fill="b.fill ? '#'+b.fill : 'none'" :stroke="b.stroke ? '#'+b.stroke : 'none'" />
          <polyline v-for="(link,i) in slide.links" :key="i" :points="link.points.map(pt => pt.x+','+pt.y).join(' ')"
            fill="none" :stroke="'#'+link.color" :stroke-width="link.weight" :stroke-dasharray="link.dash ? '6 4' : undefined"
            :marker-end="link.arrow?.endsWith('>') ? 'url(#ppt-arrow)' : undefined"
            :marker-start="link.arrow?.startsWith('<') ? 'url(#ppt-arrow)' : undefined" />
          <g v-for="(b,i) in [...slide.nodes,...slide.labels,...slide.captions]" :key="i" :transform="'translate('+b.x+' '+b.y+')'"
            :fill="b.fill ? '#'+b.fill : 'none'" :stroke="b.stroke ? '#'+b.stroke : 'none'">
            <ellipse v-if="b.figure === 'ellipse'" :cx="b.width/2" :cy="b.height/2" :rx="b.width/2" :ry="b.height/2" />
            <polygon v-else-if="polygon(b)" :points="polygon(b)" />
            <rect v-else :width="b.width" :height="b.height" :rx="b.figure === 'roundRect' ? b.height*.16 : 0" />
            <text v-for="(line,j) in b.text.split('\n')" :key="j" :x="b.align ? 0 : b.width/2"
              :y="b.height/2 + b.font*(.32+(j-(b.text.split('\n').length-1)/2)*1.25)"
              :text-anchor="b.align ? 'start' : 'middle'" :font-size="b.font" :font-weight="b.bold ? 700 : 400" stroke="none"
              :fill="'#'+b.color">{{ line }}</text>
          </g>
        </svg>
        <p v-else role="alert">汇报要点最多 12 行，请精简后预览。</p>
        <p>实际字体和连线样式可能随办公软件略有变化。</p>
      </div>
    </div>
    <footer>
      <span v-if="error" role="alert">{{ error }}</span>
      <span v-else>文件不包含工坊源码、聊天记录和节点备注。</span>
      <button class="button button--primary" type="button" :disabled="busy || tooLong" @click="download">
        <Download :size="16" />{{ busy ? '正在生成…' : '下载 PowerPoint' }}
      </button>
    </footer>
  </section>
</template>

<style scoped>
.slides, .content, .preview { flex: 1; display: flex; min-height: 0; }
.slides, .preview { flex-direction: column; }
aside { padding: 22px; flex: none; width: 305px; border-right: var(--line); overflow: auto; }
strong, .switch, .options, .preview div, footer { display: flex; gap: 7px; align-items: center; }
strong { color: var(--primary-strong); font-size: 15px; }
label, .name { display: block; margin-top: 18px; font-weight: 600; }
.switch { cursor: pointer; }
input[type=checkbox] { accent-color: var(--primary-strong); height: 16px; width: 16px; margin: 0; }
input:not([type=checkbox]), textarea { border: var(--line-strong); border-radius: 9px; box-sizing: border-box; width: 100%; padding: 8px 10px;
  margin-top: 8px; font: 400 14px/1.6 var(--font-sans); color: var(--text-primary); resize: vertical; }
p { font-size: 13px; line-height: 1.65; margin: 9px 0 0; color: var(--text-secondary); }
.options { gap: 3px; padding: 4px; border-radius: 9px; margin-top: 8px; background: #f2f4fa; }
.options button { color: var(--text-secondary); font: 600 12px var(--font-sans); flex: auto; border: 0; border-radius: 7px; background: transparent; padding: 8px 4px; }
.options button[aria-pressed=true] { color: var(--primary-strong); background: white; box-shadow: 0 2px 6px #26345b14; }
.preview { padding: 18px; justify-content: center; background: #f0f3fa; min-width: 0; }
.preview div { margin: 0 0 12px; font-weight: 600; }
.preview div span { margin-left: auto; }
.preview svg { display: block; max-height: calc(100% - 66px); aspect-ratio: 16/9; max-width: 100%; margin: 0 auto; box-shadow: 0 4px 15px #22355414; }
footer { border-top: var(--line); padding: 14px 20px; }
footer span, .preview div span { color: var(--text-secondary); font-weight: 400; margin-right: auto; }
.preview div span { margin-right: 0; }
[role=alert] { color: #a33518; }
</style>
