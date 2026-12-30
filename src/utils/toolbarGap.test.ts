import { expect, it } from 'vitest'
import * as fc from 'fast-check'
import { diagramBounds, toolbarGap } from './toolbarGap'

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

it('translates scroll from the original geometry, refreshing only on resize or replacement', () => {
  let reads = 0
  const view = { x: 10, y: 20, width: 300, height: 140 }
  const node = { localName: 'g', getBoundingClientRect() {
    reads++
    return { left: view.x, right: view.x + view.width, top: view.y, bottom: view.y + view.height }
  } }
  const wire = { ...node, localName: 'path' }
  const svg = { getBoundingClientRect: () => ({ ...view }), querySelector: () => node,
    querySelectorAll: () => [node, wire] } as unknown as SVGSVGElement
  const first = diagramBounds(svg)
  expect(first.map(box => box.node)).toEqual([node])
  view.x = -107.625
  view.y = 14.25
  const moved = diagramBounds(svg, true)
  expect(moved.map(box => box.node)).toEqual([node, wire])
  expect(moved[1]).toMatchObject({ left: -107.625, right: 192.375, top: 14.25, bottom: 154.25 })
  Object.assign(view, { x: 10, y: 20 })
  expect(diagramBounds(svg)).toEqual(first)
  expect(reads).toBe(2)
  view.width = 600
  expect(diagramBounds(svg)[0]?.right).toBe(610)
  view.height = 210
  expect(diagramBounds(svg)[0]?.bottom).toBe(230)
  diagramBounds({ ...svg })
  expect(reads).toBe(8)
})
