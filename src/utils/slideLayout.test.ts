import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { slideLayout, talkingPoints } from './slideLayout'
import { powerPoint } from './powerPoint'
import type { OfficeDiagram } from './officeDiagram'

const box = { x: 0, y: 0, width: 60, height: 40 }
const nodes = ['审核', '打款', '退回'].map((label,i) => ({ ...box, x: i*80, label }))
const chart: OfficeDiagram = {
  kind: 'flow', nodes, starts: [0], svg: '', width: 220, height: 40,
  edges: [{ from: 0, to: 1, label: '通过' }, { from: 0, to: 2, label: '驳回' }],
}

describe('presentation layout', () => {
  it('takes talking points from the first decision or first level, never annotations', () => {
    expect(talkingPoints(chart)).toBe('审核\n通过 → 打款\n驳回 → 退回')
    expect(talkingPoints({ ...chart, kind: 'mind' })).toBe('打款\n退回')
  })
  it('fits all page styles within widescreen bounds and retains the image proportions', () => {
    for (const style of ['title','split','plain'] as const) {
      for (const ratio of [.1,.5,1,2,5,12]) {
        const page = slideLayout({ ...chart, width: 40*ratio }, null, '#0a101c', style, '费用审核'.repeat(20),'审核通过后打款\n'.repeat(12))
        expect(page.image!.width/page.image!.height).toBeCloseTo(ratio)
        for (const area of [page.image!, ...page.captions]) {
          expect(area.x).toBeGreaterThanOrEqual(0)
          expect(area.y).toBeGreaterThanOrEqual(0)
          expect(area.x+area.width).toBeLessThanOrEqual(1280)
          expect(area.y+area.height).toBeLessThanOrEqual(720)
        }
        if (style === 'plain') expect(page.captions).toEqual([])
        else expect(page.captions[1].color).toBe('F5F6FF')
        expect(() => powerPoint(page)).toThrow('图片未准备好')
      }
    }
  })
  it('produces native vector objects with bounded properties and only internal references', async () => {
    const drawing = {
      nodes: nodes.map(node => ({ ...node, figure: 'rect' as const, font: 16, fill: 'F0F0FE', stroke: 'ABCDEF', text: node.label, color: '192541' })),
      links: [{ ...chart.edges[0], arrow: '-->', points: [{x:60,y:20},{x:80,y:20}], dash:false, color:'192541', weight:2 }],
      frames: [], labels: [],
    }
    const page = slideLayout(chart, drawing, 'transparent','title', '<报告>&"审批"\u0000', '')
    const blob = powerPoint(page)
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.presentationml.presentation')
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const xml = strFromU8(files['ppt/slides/slide1.xml'])
    expect(xml).toContain('&lt;报告&gt;&amp;&quot;审批&quot;')
    expect(xml).toContain('<a:stCxn id="2" idx="3"/><a:endCxn id="3" idx="1"/>')
    expect(xml).not.toMatch(/<p:pic>|\u0000|NaN|Infinity/)
    expect(strFromU8(files['ppt/slides/_rels/slide1.xml.rels'])).not.toMatch(/External|diagram\.png/)
  })
})
