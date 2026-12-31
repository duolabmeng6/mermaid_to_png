import { indexUnique } from './mermaidSourceLines'
import { expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  deleteFlowchartEdge,
  getFlowchartEdgeFromDomId,
  getFlowchartEdgeLabel,
  getFlowchartNodeLabel,
  getFlowchartParentNodeIds,
  insertFlowchartEdge,
  insertFlowchartNode,
  insertFlowchartSiblingNode,
  replaceMermaidBlockCode,
  updateFlowchartEdgeLabel,
} from './editFlowchartNode'
import {
  deleteMindmapNode,
  expandAllMindmapBranches,
  getMindmapNodeStructure,
  updateMindmapNodeLabel,
  toggleMindmapBranch,
} from './editMindmapNode'
import { extractMermaidBlocks } from './extractMermaidBlocks'
import { calculateCanvasSize, createBatchEntryName, prepareSvgForXmlParsing } from './exportDiagram'
import { isComposingKey, resolveHistoryNode } from './editorInteraction'
import { readDiagramAppearance } from './diagramAppearance'
import { createWorkDocument, importWorkDocument, serializeWorkDocument } from './workDocuments'
import { readNodeAppearance, updateNodeAppearance } from './nodeAppearance'
import { getNextPreviewZoom } from './previewNavigation'
import { RenderQueue } from './renderQueue'

const ending = fc.constantFrom('\n', '\r', '\r\n')
const count = fc.integer({ min: 1, max: 8 })
const text = fc
  .array(fc.constantFrom('中', 'a', '😀', '"', '&', '<', '>', '|', '\n'), { maxLength: 20 })
  .map((chars) => '文' + chars.join('') + '字')
const id = fc.string({ unit: fc.constantFrom('A', 'B', '_', '-', '1'), minLength: 1, maxLength: 6 })

it('含分隔符、重名、自环的 SVG 边与穷举唯一匹配一致', async () => {
  await fc.assert(
    fc.property(fc.array(id, { maxLength: 10 }), id, id, fc.constantFrom('_', '-'), (extra, a, b, sep) => {
      const ids = [a, b, ...extra]
      const body = a + sep + b
      const matches = ids.flatMap((fromNodeId) =>
        ids.flatMap((toNodeId) =>
          fromNodeId !== toNodeId && [fromNodeId + '_' + toNodeId, fromNodeId + '-' + toNodeId].includes(body)
            ? [{ fromNodeId, toNodeId }]
            : [],
        ),
      )
      expect(getFlowchartEdgeFromDomId('L_' + body + '_0', indexUnique(ids))).toEqual(
        matches.length === 1 ? matches[0] : null,
      )
      const elements = indexUnique(ids.map(key => ({ key })), node => node.key)
      expect(getFlowchartEdgeFromDomId('L_' + body + '_0', elements)).toEqual(matches.length === 1 ? matches[0] : null)
    }),
    { numRuns: 1000 },
  )
})

it('Enter 复制全部入边，Tab 只连接当前节点，标签往返', async () => {
  await fc.assert(
    fc.property(count, ending, text, (n, e, label) => {
      const parents = Array.from({ length: n }, (_, i) => 'P' + i)
      const source = ['flowchart TD', ...parents.map((p) => p + ' --> B')].join(e)
      const sibling = insertFlowchartSiblingNode(source, 'rectangle', label, 'B')!
      const child = insertFlowchartNode(source, 'rectangle', label, 'B')!
      expect(getFlowchartParentNodeIds(sibling.source, sibling.nodeId)).toEqual(parents)
      expect(getFlowchartParentNodeIds(child.source, child.nodeId)).toEqual(['B'])
      expect(getFlowchartNodeLabel(child.source, child.nodeId)).toBe(label)
    }),
  )
})

it('允许回路，拒绝重复与自连，反向边可独立删除', async () => {
  await fc.assert(
    fc.property(count, ending, (n, e) => {
      const a = 'A' + n,
        b = 'B' + n
      const source = ['flowchart TD', a + ' --> ' + b].join(e)
      const loop = insertFlowchartEdge(source, b, a)!
      expect(insertFlowchartEdge(loop, a, a)).toBeNull()
      expect(insertFlowchartEdge(loop, b, a)).toBeNull()
      const removed = deleteFlowchartEdge(loop, b, a)!
      expect(getFlowchartParentNodeIds(removed, b)).toEqual([a])
      expect(getFlowchartParentNodeIds(removed, a)).toEqual([])
    }),
  )
})

it('平行边改字只替换指定标签，保留注释和换行', async () => {
  await fc.assert(
    fc.property(count, ending, text, (n, e, label) => {
      const prefix = 'flowchart LR' + e + '%% A --> B' + e + ('A -->|旧| B' + e).repeat(n)
      const edge = { fromNodeId: 'A', toNodeId: 'B', occurrence: n }
      const next = updateFlowchartEdgeLabel(prefix + 'A --> B', edge, label)!
      expect(next.startsWith(prefix)).toBe(true)
      expect(getFlowchartEdgeLabel(next, edge)).toBe(label)
    }),
  )
})

it('多图编辑只写入指定区间，拒绝内容已经变化的区间', async () => {
  await fc.assert(
    fc.property(count, ending, fc.constantFrom('~~~', '```'), (n, e, fence) => {
      const block = [fence + 'mermaid', 'flowchart LR', 'A --> B', fence, ''].join(e)
      const source = block.repeat(n + 1)
      const diagram = extractMermaidBlocks(source)[n]
      expect(replaceMermaidBlockCode(source, diagram, 'flowchart LR\nB --> A')).toBe(
        block.repeat(n) + block.replace('A --> B', 'B --> A'),
      )
      expect(replaceMermaidBlockCode(source.replaceAll('A --> B', 'B --> A'), diagram, 'X')).toBeNull()
    }),
  )
})

it('脑图根不可删，子树计数正确，嵌套折叠后逐字还原', async () => {
  await fc.assert(
    fc.property(count, ending, fc.boolean(), (n, e, trailing) => {
      const source =
        [
          'mindmap',
          ' 根',
          '  甲(说明)后缀',
          ...Array.from({ length: n }, (_, i) => '   叶' + i),
          '  乙',
        ].join(e) + (trailing ? e : '')
      expect(deleteMindmapNode(source, 0)).toBeNull()
      expect(getMindmapNodeStructure(source)[1]).toMatchObject({
        label: '甲(说明)后缀',
        subtreeSize: n + 1,
        parentIndex: 0,
      })
      const inner = toggleMindmapBranch(source, 1)!
      expect(expandAllMindmapBranches(toggleMindmapBranch(inner, 0)!)).toBe(source)
    }),
  )
})

it('批量样式去重，清除后保留手写样式', async () => {
  await fc.assert(
    fc.property(ending, fc.integer({ min: 12, max: 24 }), (e, fontSize) => {
      const source = ['flowchart LR', 'A --> B', 'style A fill:#ffffff'].join(e)
      const style = { fill: '#ffffff', stroke: '#aaaaaa', color: '#111111', strokeWidth: 2, fontSize }
      const next = updateNodeAppearance(source, ['A', 'A', 'B'], style)!
      expect(readNodeAppearance(next, 'B')).toEqual(style)
      expect(updateNodeAppearance(next, ['A', 'B'], null)).toBe(source)
    }),
  )
})

it('输入法确认键受保护，撤销时重名节点不误聚焦', async () => {
  await fc.assert(
    fc.property(fc.boolean(), fc.integer({ min: 0, max: 255 }), count, (isComposing, keyCode, n) => {
      expect(isComposingKey({ isComposing, keyCode })).toBe(isComposing || keyCode === 229)
      const nodes = Array.from({ length: n }, (_, i) => ({ id: 'node_' + i, label: '甲' }))
      expect(resolveHistoryNode({ ...nodes[0], mindmap: true }, nodes)).toBe(n === 1 ? 'node_0' : null)
    }),
  )
})

it('缩放始终有界，安全画布尺寸与舍入公式一致', async () => {
  const dimension = fc.integer({ min: 1, max: 180000 }).map((x) => x / 10)
  await fc.assert(
    fc.property(
      dimension,
      dimension,
      fc.constantFrom(1, 2, 3, 4),
      fc.constantFrom(0, 16, 32, 48, 64),
      (width, height, scale, padding) => {
        const zoom = getNextPreviewZoom(1, width - height, 1, height)
        expect(zoom >= 0.1 && zoom <= 4).toBe(true)
        const w = Math.ceil((width + 2 * padding) * scale),
          h = Math.ceil((height + 2 * padding) * scale)
        const size = () => calculateCanvasSize({ width, height }, scale, padding)
        if (Math.max(w, h) > 16384 || w * h > 64000000) expect(size).toThrow()
        else expect(size()).toEqual({ width: w, height: h })
      },
    ),
  )
})

it('XML 空元素和空格实体规范化幂等', async () => {
  await fc.assert(
    fc.property(fc.array(fc.constantFrom('<br>', '<BR />', '<img src="x">', '&nbsp;', '&emsp;')), (parts) => {
      const result = prepareSvgForXmlParsing(parts.join(''))
      expect(prepareSvgForXmlParsing(result)).toBe(result)
      expect(result).not.toMatch(/<br>|<img src="x">|&[a-z]+;/i)
    }),
  )
})

it('文档导入保留内容、更新身份、拒绝未知版本', async () => {
  await fc.assert(
    fc.property(text, fc.jsonValue(), count, (code, raw, n) => {
      const nodeSizing = readDiagramAppearance(raw)
      expect(readDiagramAppearance(nodeSizing)).toEqual(nodeSizing)
      const doc = createWorkDocument({
        code,
        settings: {
          nodeSizing,
          theme: 'default',
          layout: 'source',
          background: 'white',
          pngScale: 2,
          pngPadding: 16,
        },
      })
      const json = serializeWorkDocument(doc)
      const copy = importWorkDocument(json)
      expect(copy.id).not.toBe(doc.id)
      expect(copy).toMatchObject({ code, settings: doc.settings })
      expect(() => importWorkDocument(JSON.stringify({ ...JSON.parse(json), version: n + 1 }))).toThrow()
    }),
  )
})

it('队列按优先级稳定串行，跳过取消项，失败不阻塞后续项', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.record({ priority: count, cancel: fc.boolean(), fail: fc.boolean() })),
      async (jobs) => {
        const queue = new RenderQueue()
        const order: number[] = []
        let active = 0
        const results = await Promise.allSettled(
          jobs.map(({ priority, cancel, fail }, i) => {
            const controller = new AbortController()
            const pending = queue.enqueue(
              async () => {
                if (++active !== 1) throw Error('overlap')
                order.push(i)
                await Promise.resolve()
                active--
                if (fail) throw Error('syntax')
              },
              priority,
              controller.signal,
            )
            if (cancel) controller.abort()
            return pending
          }),
        )
        expect(order).toEqual(
          jobs
            .map((_, i) => i)
            .filter((i) => !jobs[i].cancel)
            .sort((a, b) => jobs[b].priority - jobs[a].priority),
        )
        expect(results.map((r) => r.status)).toEqual(
          jobs.map((j) => (j.cancel || j.fail ? 'rejected' : 'fulfilled')),
        )
      },
    ),
  )
})

it('围栏开始行指向首个非空源码行', async () => {
  await fc.assert(
    fc.property(ending, count, (e, n) => {
      const source = '~~~mermaid' + e.repeat(n + 1) + 'graph TD' + e + '~~~'
      expect(extractMermaidBlocks(source)[0].startLine).toBe(n + 2)
    }),
  )
})

it('批量文件名在截断后仍可 UTF-8 往返', async () => {
  await fc.assert(
    fc.property(fc.integer({ min: 60, max: 71 }), count, (length, n) => {
      const name = createBatchEntryName('a'.repeat(length) + '😀'.repeat(n), 0)
      expect(new TextDecoder().decode(new TextEncoder().encode(name))).toBe(name)
    }),
  )
})

it('脑图形状字符和字面数字实体编辑后可读回', async () => {
  await fc.assert(
    fc.property(count, fc.constantFrom('[]', '()', '{}'), (n, shape) => {
      const label = '预算' + shape + '&#' + n + ';'
      const next = updateMindmapNodeLabel('mindmap\n 根\n  甲', 1, label)!
      expect(getMindmapNodeStructure(next)[1].label).toBe(label)
    }),
  )
})
