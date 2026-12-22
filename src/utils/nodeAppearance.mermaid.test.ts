import { describe, expect, it } from 'vitest'
import mermaid from 'mermaid'
import { updateNodeAppearance } from './nodeAppearance'

describe('生成的节点样式通过 Mermaid 实际解析器和渲染器', () => {
  it('带中文节点、手写样式与批量外观的源码可以解析并绘制', async () => {
    mermaid.initialize({ startOnLoad: false })
    const source = updateNodeAppearance('flowchart LR\n A[申请] --> B{通过?}\n style A fill:#ffffff', ['A', 'B'],
      { fill: '#eef2ff', stroke: '#6366f1', color: '#1e293b', strokeWidth: 2, fontSize: 18 })!
    const parsed = await mermaid.parse(source)
    expect(parsed.diagramType).toMatch(/^flowchart/)
    const { svg } = await mermaid.render('node-style', source)
    for (const id of ['A', 'B']) {
      const node = svg.match(new RegExp('<g class="node[^>]*data-id="' + id + '"[\\s\\S]*?</g>'))?.[0]
      expect(node).toContain('fill="#eef2ff"')
      expect(node).toContain('stroke="#6366f1"')
      expect(node).toContain('font-size="18px"')
    }
  })
})
