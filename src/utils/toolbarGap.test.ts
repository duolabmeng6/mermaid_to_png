import { expect, it } from 'vitest'
import * as fc from 'fast-check'
import { toolbarGap } from './toolbarGap'

const frame = { left: 75, top: 166, right: 1252, bottom: 707 }
const anchor = { left: 702, top: 635, right: 927, bottom: 694 }
const decision = { left: 566, top: 314, right: 775, bottom: 523 }
const no = { left: 795, top: 568, right: 835, bottom: 600 }
const yes = { left: 507, top: 568, right: 547, bottom: 600 }

it('1280 × 720 报销审批图在判断和标签之间找到空隙，避免遮住「否」', () => {
  const gap = toolbarGap(anchor, frame, 437, 34, [596, 811], [anchor, no, yes, decision])
  expect(gap).toMatchObject({ x: 596, y: 530 })
})

it('拥挤的画布不会把工具条送到远处或者窗口外', () => {
  expect(toolbarGap(anchor, frame, 437, 34, [596], [anchor, { ...frame, top: 410 }])).toBeUndefined()
  expect(toolbarGap(anchor, frame, 437, 34, [7350, 30], [anchor])).toBeUndefined()
})

it('不同宽度、顺序和重叠范围下的备选位置始终避开节点与标签', () => {
  const rect = fc.record({ x: fc.integer({ min: 0, max: 1180 }), y: fc.integer({ min: 70, max: 700 }),
    w: fc.integer({ min: 10, max: 500 }), h: fc.integer({ min: 12, max: 120 }) })
    .map(({ x, y, w, h }) => ({ left:x, right:x + w, top:y, bottom:y + h }))
  fc.assert(fc.property(fc.array(rect), fc.integer({ min: 270, max: 520 }), (rects, width) => {
    const boxes = [anchor, yes, no, ...rects]
    const slot = toolbarGap(anchor, frame, width, 34, [310, 596, 811], boxes)
    if (!slot) return
    expect(slot.x).toBeGreaterThanOrEqual(frame.left + 4)
    expect(slot.x + width).toBeLessThanOrEqual(frame.right - 4)
    expect(slot.y).toBeGreaterThanOrEqual(frame.top + 4)
    expect(slot.y + 34).toBeLessThanOrEqual(frame.bottom - 4)
    for (const box of boxes)
      expect(slot.x >= box.right || slot.x + width <= box.left || slot.y >= box.bottom || slot.y + 34 <= box.top).toBe(true)
  }))
})
