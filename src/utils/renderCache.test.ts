import { expect, it } from 'vitest'
import * as fc from 'fast-check'
import { RenderCache } from './renderCache'
import { isSmallEdit } from './editorInteraction'
import { getPngOptions } from './exportDiagram'
import { pngPaddings, pngScales } from '../types/diagram'

it('按最近访问顺序淘汰，替换、命中和清空后仍遵守两个预算', async () => {
  const key = fc.constantFrom('', '甲', '😀', 'A', 'B', 'BBB')
  const operation = fc.record({ key, type: fc.constantFrom('set', 'set', 'get', 'clear'), size: fc.nat(30) })
  await fc.assert(
    fc.property(
      fc.nat(45),
      fc.nat(5),
      fc.array(operation, { minLength: 20, maxLength: 100 }),
      (bytes, count, operations) => {
        const cache = new RenderCache<number>(bytes, count)
        let reference: { key: string; size: number; value: number }[] = []
        for (const [value, { type, key, size }] of operations.entries()) {
          const index = reference.findIndex((item) => item.key === key)
          if (type === 'clear') {
            reference = []
            cache.clear()
          } else if (type === 'get') {
            expect(cache.get(key)).toBe(reference[index]?.value)
            if (index !== -1) reference.unshift(...reference.splice(index, 1))
          } else {
            cache.set(key, value, size)
            if (index !== -1) reference.splice(index, 1)
            const cost = key.length * 2 + size
            if (cost <= bytes) reference.unshift({ key, size: cost, value })
            while (
              reference.length > count ||
              reference.reduce((total, item) => total + item.size, 0) > bytes
            )
              reference.pop()
          }
        }
        for (const { key } of operations)
          expect(cache.get(key)).toBe(reference.find((item) => item.key === key)?.value)
      },
    ),
  )
})

it('输入防抖仅匹配一次不超过两个 UTF-16 码元的替换', async () => {
  const text = fc.string({ unit: fc.constantFrom('a', 'b', '😀'), maxLength: 10 })
  await fc.assert(
    fc.property(text, text, (before, after) => {
      let matches = false
      if (before && before !== after) {
        for (let start = 0; start <= before.length; start++) {
          if (!after.startsWith(before.slice(0, start))) break
          for (let end = start; end <= Math.min(before.length, start + 2); end++) {
            const suffix = before.slice(end)
            const inserted = after.length - suffix.length - start
            if (inserted >= 0 && inserted <= 2 && after.endsWith(suffix)) matches = true
          }
        }
      }
      expect(isSmallEdit(before, after)).toBe(matches)
    }),
    { numRuns: 1000 },
  )
})

it('PNG 超限先保留留白，必要时同时降低两项，不能遗漏最后的合法组合', async () => {
  expect(getPngOptions({ width: 16300, height: 100 }, 4, 64)).toEqual({
    scales: [1],
    paddings: [0, 16, 32],
    scale: 1,
    padding: 32,
  })
  const edge = fc.integer({ min: 1, max: 170000 }).map((n) => n / 10)
  await fc.assert(
    fc.property(
      edge,
      edge,
      fc.constantFrom(...pngScales),
      fc.constantFrom(...pngPaddings),
      (width, height, scale, padding) => {
        const result = getPngOptions({ width, height }, scale, padding)
        const valid = pngPaddings.flatMap((p) =>
          pngScales.flatMap((s) => {
            const w = Math.ceil((width + p * 2) * s),
              h = Math.ceil((height + p * 2) * s)
            return w <= 16384 && h <= 16384 && w * h <= 64000000 ? [{ s, p }] : []
          }),
        )
        expect(result.scales).toEqual(valid.filter(({ p }) => p === result.padding).map(({ s }) => s))
        expect(result.paddings).toEqual(valid.filter(({ s }) => s === result.scale).map(({ p }) => p))
        const best =
          valid.find(({ s, p }) => s === scale && p === padding) ??
          valid.filter(({ p }) => p <= padding).at(-1)
        if (best) {
          expect(result.padding).toBe(best.p)
          expect(result.scale).toBe(best.s)
        } else {
          expect(result.scales).toEqual([])
          expect(result.paddings).toEqual([])
        }
      },
    ),
    { numRuns: 500 },
  )
})
