import type { NodeAppearance, NodeStyle } from './nodeAppearance'

export type NodeColors = Pick<NodeAppearance, 'fill' | 'stroke' | 'color'>
export const nodeColorPresets: { name: string; meaning?: string; colors: NodeColors }[] = [
  { name: '蓝色', meaning: '开始、提交', colors: { fill: '#e3f2fd', stroke: '#1976d2', color: '#123f75' } },
  { name: '绿色', meaning: '通过、完成', colors: { fill: '#e8f5e9', stroke: '#43a047', color: '#175933' } },
  { name: '橙色', meaning: '判断、审核', colors: { fill: '#fff3e0', stroke: '#f57c00', color: '#853f09' } },
  { name: '红色', meaning: '异常、驳回', colors: { fill: '#ffebee', stroke: '#e53935', color: '#99252d' } },
  { name: '紫色', colors: { fill: '#f1edff', stroke: '#8862dc', color: '#513394' } },
  { name: '青色', colors: { fill: '#e1f7f6', stroke: '#0d9488', color: '#115954' } },
  { name: '灰色', colors: { fill: '#f1f5f9', stroke: '#79889d', color: '#334155' } },
]

function hex(value?: string) {
  const rgb = value?.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/)
  return rgb ? '#' + rgb.slice(1).map(c => Number(c).toString(16).padStart(2, '0')).join('') : undefined
}

// Read the final SVG so themes, classDef and handwritten style statements count.
// Keep only shared values. Editing one field must leave other differences intact.
export function sharedNodeAppearance(nodes: SVGGElement[]): NodeStyle {
  let common: NodeStyle | undefined
  for (const node of nodes) {
    // Stadium and asymmetric shapes put the paint on paths inside a group.
    const shape = node.querySelector(':is(:scope, .label-container) > :is(rect, polygon, path, ellipse, circle)')
    const text = node.querySelector('.label text, :scope > text')
    const box = shape && getComputedStyle(shape)
    const label = text && getComputedStyle(text)
    // Mermaid 13's hand-drawn plugin draws a hatch for the fill and a second
    // path for the outline, using their stroke colors instead of a filled rect.
    const rough = !shape ? node.querySelectorAll<SVGPathElement>(':scope > g > path') : []
    const hatch = rough.length > 1 ? getComputedStyle(rough[0]) : undefined
    const outline = rough.length > 1 ? getComputedStyle(rough[rough.length - 1]) : undefined
    const current: NodeStyle = {
      fill: hex(box?.fill ?? hatch?.stroke), stroke: hex(box?.stroke ?? outline?.stroke), color: hex(label?.fill),
      strokeWidth: box ? parseFloat(box.strokeWidth) : outline ? parseFloat(outline.strokeWidth) : undefined,
      fontSize: label ? parseFloat(label.fontSize) : undefined,
    }
    if (!common) common = current
    else for (const key of Object.keys(common) as (keyof NodeAppearance)[]) {
      if (current[key] !== common[key]) delete common[key]
    }
  }
  return common ?? {}
}
