import { expect, it } from 'vitest'
import * as fc from 'fast-check'
import { sharingOptions } from './documentSharing'
import { updateFlowchartNodeAnnotation } from './nodeAnnotation'
import {
  expandAllMindmapBranches, getMindmapFoldedCounts, mindmapAnnotations, toggleMindmapBranch,
  updateMindmapNodeAnnotation,
} from './editMindmapNode'

const details = { note: '楼层信息', url: 'https://example.invalid/floor/6' }

it('在多张 Markdown 图中只移除工坊附加资料，保留已有注释、配色和行尾', () => {
  fc.assert(fc.property(fc.constantFrom('\n', '\r\n', '\r'), fc.boolean(), fc.boolean(), (eol, n, u) => {
    const source = ['graph LR', 'A[签收] --> B[归档]', '%% 保留普通注释', 'style A fill:#abcd12'].join(eol)
    const note = { note: n ? details.note : '', url: u ? details.url : '' }
    const annotated = updateFlowchartNodeAnnotation(source, 'A', note)
    const wrap = (block: string) => ['# 第一天', '~~~mermaid', block, '~~~', '正文网址 https://example.invalid',
      '~~~mermaid', block, '~~~'].join(eol)
    expect(sharingOptions(wrap(annotated))).toEqual(n || u
      ? { notes: n ? 2 : 0, links: u ? 2 : 0, code: wrap(source) } : undefined)
  }))
})

it('嵌套收起的脑图也能清除资料，同一分支仍处于折叠状态', () => {
  const original = 'mindmap\n  计划\n    上海\n      签收\n        工号\n      报销\n    成都'
  let annotated = updateMindmapNodeAnnotation(original, 3, details)!
  annotated = updateMindmapNodeAnnotation(annotated, 0, { note: '勿分享', url: '' })!
  const fold = (code: string) => toggleMindmapBranch(toggleMindmapBranch(code, 2)!, 1)!
  const source = fold(annotated)
  const share = sharingOptions(source)!
  expect(share).toMatchObject({ notes: 2, links: 1 })
  const clean = share.code!
  expect(getMindmapFoldedCounts(clean)).toEqual(getMindmapFoldedCounts(source))
  expect(expandAllMindmapBranches(clean)).toBe(original)
  expect(getMindmapFoldedCounts(toggleMindmapBranch(clean, 1)!)).toEqual(new Map([[2, 1]]))
  expect(mindmapAnnotations(expandAllMindmapBranches(source)!)).toHaveLength(2)
  expect(sharingOptions(clean)).toBeUndefined()
  expect(sharingOptions(fold(original))).toBeUndefined()
})

it('原生链接、纯注释不弹窗，损坏或未知的资料不标成安全分享', () => {
  expect(sharingOptions('graph LR\nA[保留]\n%% 注释\nclick A "https://example.invalid"')).toBeUndefined()
  for (const marker of ['fold:v1 broken', 'flow-note:v99 other', 'node-note:v1 /broken/']) {
    expect(sharingOptions('mindmap\n  A\n    %% mermaid-image-studio:' + marker)?.code).toBeNull()
  }
})
