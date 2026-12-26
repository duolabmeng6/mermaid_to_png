import type { Bounds, OfficeDiagram } from './officeDiagram'
import type { SlideBox, SlideDrawing } from './slideDiagram'

export interface Slide extends SlideDrawing {
  background: string
  image?: Bounds
  captions: SlideBox[]
}
export type SlideStyle = 'split' | 'title' | 'plain'

export function talkingPoints(chart: OfficeDiagram) {
  const first = chart.nodes[0]
  const lines: string[] = []
  const counts = new Map<number, number>()
  for (const { from } of chart.edges) counts.set(from, (counts.get(from) || 0) + 1)
  const branch = chart.edges.find(({ from }) => counts.get(from)! > 1)?.from
  if (chart.kind === 'mind') {
    for (const { from, to } of chart.edges) if (!from) lines.push(chart.nodes[to].label)
  } else if (branch !== undefined) {
    lines.push(chart.nodes[branch].label)
    for (const { from, to, label } of chart.edges) if (from === branch) {
      lines.push((label ? label + ' → ' : '') + chart.nodes[to].label)
    }
  } else if (chart.starts.length) {
    const ends = chart.nodes.filter((_,i) => !counts.has(i))
    lines.push('起点　' + chart.starts.map(i => chart.nodes[i].label).join('、'))
    if (ends.length) lines.push('终点　' + ends.map(node => node.label).join('、'))
  } else if (first) lines.push(first.label)
  return lines.slice(0, 5).map(item => item.replace(/\s+/g, ' ')).join('\n').slice(0, 240)
}

// Approximate font advance in em for mixed Latin and Chinese captions.
// Explicit line breaks give Office and the in-browser preview the same flow.
function units(char: string) { return /[^\x00-\xff]/u.test(char) ? 1 : /[MW@]/.test(char) ? .91 : .6 }
function wrap(text: string, size: number, width: number) {
  return text.split(/\r?\n/).flatMap(line => {
    const lines: string[] = []
    let row = '', w = 0
    for (const ch of line) {
      const amount = units(ch) * size
      if (row && w + amount > width) { lines.push(row); row = ''; w = 0 }
      row += ch
      w += amount
    }
    return [...lines, row]
  })
}
function fitted(text: string, font: number, width: number, height: number) {
  const lines = text.split('\n')
  const longest = Math.max(1, ...lines.map(line => Array.from(line).reduce((sum, ch) => sum + units(ch),0)))
  return Math.max(1.4, Math.min(font, width / longest, height / (1.32 * lines.length)))
}

export function slideLayout(chart: OfficeDiagram, drawing: SlideDrawing | null, background: string,
  style: SlideStyle, title: string, notes: string): Slide {
  const bg = /^#[\da-f]{6}$/i.test(background) ? background.slice(1) : 'FFFFFF'
  const dark = parseInt(bg.slice(0,2),16)*.3 + parseInt(bg.slice(2,4),16)*.6 + parseInt(bg.slice(4),16)*.1 < 130
  const ink = dark ? 'F5F6FF' : '152343', accent = dark ? 'A9B4FF' : '5146D9'
  const captions: SlideBox[] = []
  function caption(text: string, color: string, x: number, y: number, width: number, height: number, font: number, bold = false, fill = '') {
    captions.push({ figure: 'rect', color, text, x, y, height, width, font, bold, fill, stroke: '', align: 'left' })
  }
  title = title.trim().replace(/\s+/g, ' ').slice(0,120)
  let left = 42, top = 32
  if (style === 'split') {
    left = 520
    const headline = title.trim() || '图表概览'
    let font = 46, lines = wrap(headline, font, 410)
    while (lines.length * font * 1.3 > 176) lines = wrap(headline, --font, 410)
    const memo = notes.trim().replace(/\n{3,}/g, '\n\n')
    let bodySize = 28, body = wrap(memo, bodySize, 410)
    while (body.length * bodySize * 1.35 > 350 && bodySize > 10) body = wrap(memo, --bodySize, 410)
    const h = lines.length * font * 1.3
    const bodyHeight = notes.trim() ? bodySize * 1.35 * body.length : 0
    const start = Math.max(30, (720 - h - bodyHeight - 68) / 2)
    caption('', ink, 62, start, 58, 7, 1, false, accent)
    caption(lines.join('\n'), ink, 62, start+25, 428, h, font, true)
    if (bodyHeight) caption(body.join('\n'), dark ? 'D0DAEF' : '465783', 62, start+h+60, 428, bodyHeight, bodySize)
  } else if (style === 'title') {
    const headline = title.trim() || '图表概览'
    caption('', ink, 48, 30, 7, 37, 1, false, accent)
    caption(headline, ink, 74, 20, 1164, 58, fitted(headline, 32, 1140, 58), true)
    top = 90
  }
  const width = 1280-left-42, height = 720-top-32
  const scale = Math.min(width / chart.width, height / chart.height)
  const dx = left+(width-chart.width*scale)/2, dy = top+(height-chart.height*scale)/2
  const point = ({ x,y }: { x: number; y: number }) => ({ x: dx+x*scale, y: dy+y*scale })
  function box(node: SlideBox) {
    const w = node.width*scale, h = node.height*scale
    const margin = node.figure === 'diamond' ? .71 : .94
    const font = fitted(node.text, Math.min(36, node.font*scale), w*margin, h*margin)
    return { ...node, ...point(node), width: w, height: h, font }
  }
  const slide: Slide = { background: bg, captions, frames: [], nodes: [], labels: [], links: [] }
  if (!drawing) slide.image = { x: dx, y: dy, width: chart.width*scale, height: chart.height*scale }
  else {
    slide.frames = drawing.frames.map(box)
    slide.nodes = drawing.nodes.map(box)
    slide.labels = drawing.labels.map(box)
    slide.links = drawing.links.map(link => ({ ...link, points: link.points.map(point), weight: Math.min(6,Math.max(1.4,link.weight*scale)) }))
  }
  return slide
}
