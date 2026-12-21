import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { hasNodeAppearance, readNodeAppearance, updateNodeAppearance, type NodeAppearance } from './nodeAppearance'
import { deleteFlowchartNode } from './editFlowchartNode'

const source = 'flowchart LR\n  A[申请] --> B[审批]\n  style A fill:#ffffff'
const style: NodeAppearance = { fill: '#eef2ff', stroke: '#6366f1', color: '#1e293b', strokeWidth: 2, fontSize: 18 }

describe('节点外观源码编辑', () => {
  it('批量样式写入原生 style 语法，用户自己的样式保持原样', () => {
    const next = updateNodeAppearance(source, ['A', 'B'], style)!
    expect(next.startsWith(source)).toBe(true)
    expect(next).toContain('style B fill:#eef2ff,stroke:#6366f1,color:#1e293b,stroke-width:2px,font-size:18px')
    expect(readNodeAppearance(next, 'A')).toEqual(style)
    expect(readNodeAppearance(next, 'B')).toEqual(style)
  })
  it('连续调整不会累积样式块，单节点恢复不影响其他节点', () => {
    const first = updateNodeAppearance(source, ['A', 'B'], style)!
    const second = updateNodeAppearance(first, ['A'], { ...style, fontSize: 22 })!
    expect(second.match(/node-appearance:v1/g)).toHaveLength(1)
    expect(readNodeAppearance(second, 'A')?.fontSize).toBe(22)
    const reset = updateNodeAppearance(second, ['A'], null)!
    expect(readNodeAppearance(reset, 'A')).toBeNull()
    expect(readNodeAppearance(reset, 'B')).toEqual(style)
    expect(updateNodeAppearance(reset, ['B'], null)).toBe(source)
  })
  it('多选仅改一个属性，恢复原色时保留各自的字号、粗细和手写样式', () => {
    const first = updateNodeAppearance(source, ['A'], style)!
    const second = updateNodeAppearance(first, ['B'], { strokeWidth: 4 })!
    const batch = updateNodeAppearance(second, ['A', 'B'], { stroke: '#332211' })!
    expect(batch.startsWith(source)).toBe(true)
    expect(readNodeAppearance(batch, 'A')).toEqual({ ...style, stroke: '#332211' })
    expect(readNodeAppearance(batch, 'B')).toEqual({ strokeWidth: 4, stroke: '#332211' })
    expect(hasNodeAppearance(batch, ['B'], true)).toBe(true)
    const reset = updateNodeAppearance(batch, ['A', 'B'], 'resetColors')!
    expect(readNodeAppearance(reset, 'A')).toEqual({ strokeWidth: 2, fontSize: 18 })
    expect(readNodeAppearance(reset, 'B')).toEqual({ strokeWidth: 4 })
    expect(hasNodeAppearance(reset, ['A', 'B'], true)).toBe(false)
    expect(hasNodeAppearance(reset, ['B'])).toBe(true)
    expect(updateNodeAppearance(reset, ['A', 'B'], null)).toBe(source)
  })
  it('重复改色只保留一份样式并能逐字还原原稿', () => {
    const field = fc.constantFrom('fill', 'stroke', 'color')
    const rgb = fc.integer({ min: 0, max: 0xffffff }).map(n => '#' + n.toString(16).padStart(6, '0'))
    fc.assert(fc.property(fc.constantFrom('\n', '\r\n', '\r'), fc.array(fc.tuple(field, rgb), { minLength: 1, maxLength: 12 }),
      (ending, changes) => {
        const original = source.replaceAll('\n', ending) + ending
        let current = original
        for (const [key, value] of changes) current = updateNodeAppearance(current, ['A', 'B'], { [key]: value })!
        expect(current.match(/node-appearance:v2/g)).toHaveLength(1)
        expect(readNodeAppearance(current, 'A')).toEqual(Object.fromEntries(changes))
        const removed = deleteFlowchartNode(current, 'A')!
        expect(readNodeAppearance(removed, 'A')).toBeNull()
        expect(readNodeAppearance(removed, 'B')).toEqual(Object.fromEntries(changes))
        expect(updateNodeAppearance(current, ['A', 'B'], 'resetColors')).toBe(original)
      }))
  })
  it('恢复原有换行格式和末尾换行', () => {
    for (const ending of ['\n', '\r\n', '\r']) {
      const original = `flowchart LR${ending} A[中文]${ending}`
      const styled = updateNodeAppearance(original, ['A'], style)!
      expect(updateNodeAppearance(styled, ['A'], null)).toBe(original)
    }
  })
  it('非法节点或样式整批拒绝，不进行部分修改', () => {
    expect(updateNodeAppearance(source, ['A', 'missing'], style)).toBeNull()
    expect(updateNodeAppearance(source, ['A;B'], style)).toBeNull()
    expect(updateNodeAppearance(source, ['A'], {})).toBeNull()
    expect(updateNodeAppearance(source, ['A'], { fill: '#123456,stroke:red' })).toBeNull()
    expect(updateNodeAppearance(source, ['B'], { strokeWidth: 3.25 })).toBeNull()
    expect(updateNodeAppearance(source, ['A'], { ...style, fill: '#fff;stroke:red' })).toBeNull()
    expect(updateNodeAppearance(source, ['A'], { ...style, fontSize: 99 })).toBeNull()
    expect(updateNodeAppearance('mindmap\n 根', ['node_0'], style)).toBeNull()
  })
  it('删除已设置外观的节点后仍能修改其余节点', () => {
    const styled = updateNodeAppearance(source, ['A', 'B'], style)!
    const deleted = deleteFlowchartNode(styled, 'A')!
    const next = updateNodeAppearance(deleted, ['B'], { ...style, color: '#000000' })!
    expect(readNodeAppearance(next, 'B')?.color).toBe('#000000')
    expect(readNodeAppearance(next, 'A')).toBeNull()
  })
  it('不删除被用户扩展过的样式块', () => {
    const edited = updateNodeAppearance(source, ['A'], style)!.replace('stroke-width:2px', 'stroke-width:2px,opacity:0.8')
    expect(updateNodeAppearance(edited, ['A'], null)).toBe(edited)
  })
  it('不接管缺项的旧版样式块或手工扩展的新版样式块', () => {
    const changed = updateNodeAppearance(source, ['A'], { stroke: '#234abc' })!
    for (const edited of [changed.replace('appearance:v2', 'appearance:v1'),
      changed.replace('#234abc', '#234abc,opacity:0.6'), changed.replace('#234abc', '#234abc,stroke:#abcdef')]) {
      expect(readNodeAppearance(edited, 'A')).toBeNull()
      expect(updateNodeAppearance(edited, ['A'], 'resetColors')).toBe(edited)
    }
  })
  it('样式块后新增节点后仍可更新与恢复，不残留旧样式', () => {
    const styled = updateNodeAppearance(source, ['A'], style)!
    const withNewNode = styled + '\n C[后来新增]'
    const changed = updateNodeAppearance(withNewNode, ['A'], { ...style, fontSize: 22 })!
    expect(changed.match(/node-appearance:v1/g)).toHaveLength(1)
    expect(updateNodeAppearance(changed, ['A'], null)).toBe(source + '\n C[后来新增]')
  })
  it('引号中的示例标记不是托管样式块', () => {
    const fake = 'flowchart LR\n A["示例\n%% mermaid-image-studio:node-appearance:v1\nstyle A fill:#eef2ff,stroke:#6366f1,color:#1e293b,stroke-width:2px,font-size:18px\n%% mermaid-image-studio:node-appearance:end\n结束"]'
    expect(readNodeAppearance(fake, 'A')).toBeNull()
  })

})
