import { expect, it } from 'vitest'
import * as fc from 'fast-check'
import { batchItem, moveChartViews, type ChartView } from './batchScope'
import { toggleMindmapBranch } from './editMindmapNode'
import { extractMermaidBlocks } from './extractMermaidBlocks'

const tree = 'mindmap\n  招聘\n    内部\n      预算\n    公开'
const other = 'graph LR\nA --> B'
const chapter = (code: string, title = '计划') => '# ' + title + '\n~~~mermaid\n' + code + '\n~~~\n'
const visible = (source = tree): ChartView => ({ source, view: toggleMindmapBranch(source, 1)!, scope: 'visible' })

it('多个已折叠图块调序、插入、删除后，打包只使用对应的视图', () => {
  fc.assert(fc.property(fc.uniqueArray(fc.nat(99), { minLength: 2, maxLength: 16 }), fc.nat(), (ids, seed) => {
    const chapters = ids.map(id => chapter(tree.replace('招聘', '招聘' + id)))
    const before = extractMermaidBlocks(chapters.join(''))
    const saved = new Map(before.map((block, i) => [i, visible(block.code)]))
    chapters.reverse().splice(seed % ids.length, 1)
    const after = extractMermaidBlocks(chapter(other) + chapters.join(''))
    const moved = moveChartViews(saved, before, after)
    expect(moved.size).toBe(ids.length - 1)
    expect(moved.has(0)).toBe(false)
    for (let i = 1; i < after.length; i++) {
      const item = batchItem(after[i], i, moved.get(i))
      expect(item).toMatchObject({ full: after[i].code, count: 3, total: 4, expanded: false, review: true })
      expect(item.visible).not.toContain('预算')
    }
  }))
})

it('相同源码用标题区分，相同标题和源码按出现顺序保留各自范围', () => {
  const a = chapter(tree, '甲'), b = chapter(tree, '乙')
  const before = extractMermaidBlocks(a + b + a)
  const after = extractMermaidBlocks(b + a + chapter(other) + a)
  const saved = new Map([[1, { ...visible(), scope: 'full' as const }], [2, visible()]])
  const moved = moveChartViews(saved, before, after)
  expect([...moved.keys()].sort()).toEqual([0, 3])
  expect(moved.get(0)).toEqual(saved.get(1))
  expect(moved.get(3)).toEqual(saved.get(2))
})

it('改标题沿用原图的视图，手动修改后只从新源码重建折叠，不给替换稿套用旧视图', () => {
  const before = extractMermaidBlocks(chapter(tree))
  const saved = new Map([[0, visible()]])
  const renamed = extractMermaidBlocks(chapter(tree, '新标题'))
  expect(moveChartViews(saved, before, renamed)).toEqual(saved)
  const changed = tree.replace('公开', '简历')
  const after = extractMermaidBlocks(chapter(changed))
  expect(moveChartViews(saved, before, after, 0).get(0)).toEqual(visible(changed))
  expect(moveChartViews(saved, before, after).size).toBe(0)
  expect(moveChartViews(saved, before, extractMermaidBlocks(chapter(other)), 0).size).toBe(0)
  expect(moveChartViews(saved, before, [], 0).size).toBe(0)
})
