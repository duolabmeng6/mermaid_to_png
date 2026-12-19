import { expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  deleteFlowchartEdge,
  deleteFlowchartNodes,
  getFlowchartNodeLabel,
  getNextFlowchartNodeId,
  getFlowchartParentNodeIds,
  updateFlowchartNodeLabel,
  getFlowchartEdgeLabel,
  updateFlowchartEdgeLabel,
  insertFlowchartEdge,
  insertFlowchartNode,
  isFlowchartSource,
  reorderFlowchartNode,
} from './editFlowchartNode'
import {
  deleteMindmapNodes,
  getMindmapNodeStructure,
  insertMindmapNode,
  isMindmapSource,
  shiftMindmapNode,
  moveMindmapNode,
  expandAllMindmapBranches,
  toggleMindmapBranch,
  getMindmapFoldedCount,
  getMindmapFoldedCounts,
  insertMindmapSibling,
  updateMindmapNodeAnnotation,
  readMindmapNodeAnnotation,
} from './editMindmapNode'
import { extractMermaidBlocks } from './extractMermaidBlocks'
import { applyDiagramLayout } from './applyDiagramLayout'
import {
  encodeCommentData,
  readFlowchartNodeAnnotation,
  updateFlowchartNodeAnnotation,
} from './nodeAnnotation'

const eol = fc.constantFrom('\n', '\r\n', '\r')
const spacing = fc.constantFrom('', ' ', '\t', '  ')
const unit = fc.constantFrom(' ', '\t', '  ', '    ')
const size = fc.integer({ min: 1, max: 6 })
const word = fc
  .array(fc.constantFrom('中', '😋', '&', '|', ';', '#124;', '#35;', '%%', '"', 'A-->B', '[B]', '\n'), {
    maxLength: 12,
  })
  .map((xs) => '字' + xs.join('') + '末')
const labels = (source: string) => getMindmapNodeStructure(source).map((node) => node.label)

it('紧凑连线、英文边文字与带伪引用的标签中仅真实节点可以编辑', async () => {
  await fc.assert(
    fc.property(
      eol,
      spacing,
      fc.constantFrom('-->', '==>', '-.->', '-->|"A;B | C"|', '-- B -->'),
      word,
      (e, space, op, label) => {
        const line = 'step-1' + space + op + space + 'C'
        const source = ['flowchart TD', '  D["B --> C; %% A"]', line, '  B[原文]'].join(e)
        expect(getFlowchartNodeLabel(source, 'step-1')).toBe('step-1')
        expect(getFlowchartParentNodeIds(source, 'C')).toEqual(['step-1'])
        expect(insertFlowchartEdge(source, 'step-1', 'C')).toBeNull()
        const updated = updateFlowchartNodeLabel(source, 'B', label)!
        expect(updated.startsWith(source.slice(0, source.lastIndexOf('B[')))).toBe(true)
        expect(getFlowchartNodeLabel(updated, 'B')).toBe(label)
        expect(deleteFlowchartNodes(source, ['B'])).toBe(source.slice(0, source.lastIndexOf('  B[')))
      },
    ),
  )
})

it('链式批量删除与保留子图一致，不跨被删节点新增边', async () => {
  await fc.assert(
    fc.property(eol, fc.array(fc.boolean(), { minLength: 2, maxLength: 16 }), spacing, (e, flags, space) => {
      flags[0] = true
      const ids = flags.map((_, i) => 'V' + i)
      const removed = ids.filter((_, i) => flags[i])
      const kept = ids.filter((_, i) => !flags[i])
      const edge = space + '-->|"x;V1|V2"|' + space
      const source = [
        'flowchart LR',
        '  ' + ids.map((id) => id + '["节点' + id + '"]').join(edge),
        '  class ' + ids.join(',') + ' hot',
        '  classDef hot fill:#ffffff',
        '  %% V1 --> V2',
      ].join(e)
      const out = deleteFlowchartNodes(source, [...removed, ...removed].reverse())!
      expect(out).toBe(deleteFlowchartNodes(source, removed))
      expect(out.endsWith('  classDef hot fill:#ffffff' + e + '  %% V1 --> V2')).toBe(true)
      if (kept.length) expect(out).toContain('  class ' + kept.join(',') + ' hot')
      for (const [i, id] of ids.entries()) {
        expect(getFlowchartNodeLabel(out, id)).toBe(flags[i] ? null : '节点' + id)
        expect(getFlowchartParentNodeIds(out, id)).toEqual(
          !flags[i] && i > 0 && !flags[i - 1] ? [ids[i - 1]] : [],
        )
      }
    }),
  )
})

it('单条边改字和删除只作用在目标出现位置，保留首尾和其他引用', async () => {
  await fc.assert(
    fc.property(word, eol, spacing, size, (label, e, space, count) => {
      const edge = { fromNodeId: 'A', toNodeId: 'B', occurrence: count }
      const prefix = 'flowchart LR' + e + 'A["A --> B"]' + e + ('A -->|前| B' + e).repeat(count)
      const suffix = ' %% 保留' + e + 'B-->C'
      const source = prefix + 'A' + space + '-->' + space + 'B' + suffix
      const next = updateFlowchartEdgeLabel(source, edge, label)!
      expect(next.startsWith(prefix)).toBe(true)
      expect(next.endsWith(suffix)).toBe(true)
      expect(getFlowchartEdgeLabel(next, edge)).toBe(label)
      expect(deleteFlowchartEdge(next, 'A', 'B', count)).toBe(prefix + suffix.trimStart())
    }),
  )
})

it('保留分组连线其余端点，拒绝单独改写共用的边操作符', async () => {
  await fc.assert(
    fc.property(eol, spacing, word, (e, space, label) => {
      const source = 'flowchart LR' + e + 'A & B' + space + '-->' + space + 'C & D'
      expect(getFlowchartParentNodeIds(source, 'C')).toEqual(['A', 'B'])
      expect(deleteFlowchartEdge(source, 'A', 'C')).toBeNull()
      expect(updateFlowchartEdgeLabel(source, { fromNodeId: 'B', toNodeId: 'C' }, label)).toBeNull()
      expect(deleteFlowchartNodes(source, ['B', 'D'])).toBe(
        'flowchart LR' + e + 'A' + space + '-->' + space + 'C',
      )
    }),
  )
})

it('同级排序保持每个子节点的原始父节点和注释，跨级及多入边拒绝', async () => {
  await fc.assert(
    fc.property(size, eol, spacing, (count, e, space) => {
      const items = Array.from(
        { length: count + 2 },
        (_, i) => ' R' + space + '-->' + space + 'N' + i + ' %% ' + i,
      )
      const source = ['flowchart LR', ...items].join(e)
      const moved = reorderFlowchartNode(source, 'N' + (count + 1), 'N0')!
      expect(moved).toBe(['flowchart LR', items.at(-1), ...items.slice(0, -1)].join(e))
      expect(reorderFlowchartNode(source + e + ' X --> N0', 'N1', 'N0')).toBeNull()
      expect(reorderFlowchartNode(source + e + ' X --> Other', 'Other', 'N0')).toBeNull()
    }),
  )
})

it('注释与链接只跟随目标节点，删除不会污染重用的编号', async () => {
  await fc.assert(
    fc.property(word, eol, size, (text, e, n) => {
      const note = { note: text, url: 'https://example.org/?n=' + n }
      const source = 'flowchart LR' + e + ' A --> B --> C'
      const both = updateFlowchartNodeAnnotation(updateFlowchartNodeAnnotation(source, 'A', note), 'B', note)
      const result = deleteFlowchartNodes(both, ['B', 'C'])!
      expect(readFlowchartNodeAnnotation(result, 'A')).toEqual(note)
      expect(readFlowchartNodeAnnotation(result + e + 'B', 'B')).toBeNull()
      expect(updateFlowchartNodeAnnotation(both, 'B', { note: '', url: '' })).toBe(
        updateFlowchartNodeAnnotation(source, 'A', note),
      )
    }),
  )
})

// A tree model independent of source offsets. Indices are preorder positions.
const tree = fc
  .array(fc.array(fc.nat(2), { maxLength: 4 }), { minLength: 2, maxLength: 6 })
  .map((branches) => {
    const nodes: { label: string; depth: number; parent: number }[] = [{ label: '根', depth: 0, parent: -1 }]
    function append(depth: number, parent: number) {
      const index = nodes.length
      nodes.push({ label: '节点' + index, depth, parent })
      return index
    }
    for (const children of branches) {
      const branch = append(1, 0)
      for (const count of children) {
        const child = append(2, branch)
        for (let i = 0; i < count; i++) append(3, child)
      }
    }
    return nodes
  })

it('树的父索引、深度与子树区间匹配模型，多个选中祖先覆盖全部后代', async () => {
  await fc.assert(
    fc.property(
      tree,
      eol,
      unit,
      fc.boolean(),
      fc.array(fc.nat(), { minLength: 1, maxLength: 20 }),
      (nodes, e, u, trailing, choices) => {
        const selected = new Set(choices.map((n) => 1 + (n % (nodes.length - 1))))
        const rows = nodes.map(
          ({ depth, label }) => u.repeat(depth + 1) + label + e + u.repeat(depth + 2) + '%% ' + label,
        )
        const source = ['mindmap', ...rows, '%% 图外说明'].join(e) + (trailing ? e : '')
        const structure = getMindmapNodeStructure(source)
        const kept: string[] = []
        const removed = new Set<number>()
        for (const [index, node] of nodes.entries()) {
          const end = nodes.findIndex((other, j) => j > index && other.depth <= node.depth)
          expect(structure[index]).toEqual({
            index,
            label: node.label,
            depth: node.depth,
            parentIndex: index ? node.parent : null,
            subtreeSize: (end < 0 ? nodes.length : end) - index,
          })
          if (selected.has(index) || removed.has(node.parent)) removed.add(index)
          else kept.push(rows[index])
        }
        const ids = [...selected].map((i) => 'node_' + i)
        expect(deleteMindmapNodes(source, ids)).toBe(
          ['mindmap', ...kept, '%% 图外说明'].join(e) + (trailing ? e : ''),
        )
        expect(deleteMindmapNodes(source, [...ids, 0])).toBeNull()
        expect(deleteMindmapNodes(source, [nodes.length, ...ids])).toBeNull()
      },
    ),
  )
})

it('删除末尾分支后再插入，不会把后代挂到保留分支', async () => {
  await fc.assert(
    fc.property(tree, eol, unit, fc.boolean(), (nodes, e, u, trailing) => {
      const source =
        ['mindmap', ...nodes.map((n) => u.repeat(n.depth + 1) + n.label)].join(e) + (trailing ? e : '')
      const last = nodes.filter((n) => n.depth === 1).at(-1)!
      const index = nodes.indexOf(last)
      const cut = deleteMindmapNodes(source, [index, nodes.length - 1])!
      const added = insertMindmapNode(cut, 'default', '新增', 0)!
      expect(added.nodeIndex).toBe(index)
      expect(labels(added.source)).toEqual([...nodes.slice(0, index).map((n) => n.label), '新增'])
      expect(added.source.endsWith(e)).toBe(trailing)
    }),
  )
})

it('折叠多棵子树、互换同级后还原，保留所有换行和图文', async () => {
  await fc.assert(
    fc.property(tree, eol, unit, fc.boolean(), (nodes, e, u, trailing) => {
      const source =
        ['mindmap', ...nodes.map((n) => u.repeat(n.depth + 1) + n.label)].join(e) + (trailing ? e : '')
      let folded = source
      for (let index = nodes.length - 1; index >= 1; index--) {
        if (nodes[index + 1]?.parent === index) folded = toggleMindmapBranch(folded, index)!
      }
      const shifted = shiftMindmapNode(folded, 1, 1)!
      const reversed = shiftMindmapNode(shifted, 2, -1)!
      expect(expandAllMindmapBranches(reversed)).toBe(source)
      expect(expandAllMindmapBranches(toggleMindmapBranch(folded, 0)!)).toBe(source)
    }),
  )
})

it('带备注的分支移动到折叠目标后两棵子树都可以恢复，禁止移入自身后代', async () => {
  await fc.assert(
    fc.property(size, size, eol, unit, word, fc.boolean(), (a, b, e, u, text, reverse) => {
      const branch = (name: string, count: number) => [
        u + name,
        ...Array.from({ length: count }, (_, i) => u + u + name + i),
      ]
      const source = [
        'mindmap',
        '根',
        ...(reverse ? branch('乙', b) : branch('甲', a)),
        ...(reverse ? branch('甲', a) : branch('乙', b)),
      ].join(e)
      const note = { note: text, url: '' }
      const original = reverse ? b + 2 : 1
      expect(moveMindmapNode(source, original, original + 1)).toBeNull()
      const annotated = updateMindmapNodeAnnotation(source, original, note)!
      const folded = toggleMindmapBranch(annotated, reverse ? 1 : a + 2)!
      const moved = moveMindmapNode(folded, reverse ? 2 : 1, reverse ? 1 : a + 2)!
      expect(getMindmapFoldedCount(moved, 1)).toBe(0)
      const structure = getMindmapNodeStructure(expandAllMindmapBranches(moved)!)
      expect(structure.map((n) => n.label)).toEqual([
        '根',
        '乙',
        ...Array.from({ length: b }, (_, i) => '乙' + i),
        '甲',
        ...Array.from({ length: a }, (_, i) => '甲' + i),
      ])
      expect(structure[b + 2].parentIndex).toBe(1)
      expect(readMindmapNodeAnnotation(moved, b + 2)).toEqual(note)
      const sibling = insertMindmapSibling(moved, b + 2, '同级')!
      expect(getMindmapNodeStructure(sibling.source)[sibling.nodeIndex].parentIndex).toBe(1)
    }),
  )
})

it('用户样式紧邻箭头时不吞字符，保留既有编号前缀', async () => {
  await fc.assert(
    fc.property(fc.array(fc.nat(999)), fc.constantFrom('-->', '---', '-.->', '==>'), (ids, arrow) => {
      const source = 'flowchart LR\nA:::red-blue' + arrow + 'B\n%% ' + ids.map((i) => 'newNode' + i).join(' ')
      expect(getFlowchartParentNodeIds(source, 'B')).toEqual(['A'])
      let i = 1
      while (source.includes('newNode' + i)) i++
      expect(getNextFlowchartNodeId(source)).toBe('newNode' + i)
    }),
  )
})

it('用脑图编号或 DOM 节点名插入均返回实际新增索引，可直接编辑且不影响同级顺序', async () => {
  await fc.assert(
    fc.property(
      tree,
      eol,
      unit,
      fc.nat(),
      fc.boolean(),
      fc.constantFrom('rectangle' as const, 'circle' as const, 'default' as const),
      (nodes, ending, indent, n, fold, shape) => {
        const index = n % nodes.length
        const original = ['mindmap', ...nodes.map((node) => indent.repeat(node.depth + 1) + node.label)].join(
          ending,
        )
        const source = fold ? (toggleMindmapBranch(original, index) ?? original) : original
        const positions = getMindmapNodeStructure(original)
        const expectedIndex = index + positions[index].subtreeSize
        const id = 'node_' + index
        const a = insertMindmapNode(source, shape, '新增', index)!
        expect(a.nodeIndex).toBe(expectedIndex)
        expect(insertMindmapNode(source, shape, '新增', id)).toEqual(a)
        expect(insertMindmapNode(source, '新增', id, shape)).toEqual(a)
        expect(insertMindmapNode(source, '新增', String(index), shape)).toEqual(a)
        expect(insertMindmapNode(source, '新增', id)).toEqual(
          insertMindmapNode(source, 'default', '新增', index),
        )
        const updated = getMindmapNodeStructure(a.source)
        expect(updated[expectedIndex]).toMatchObject({ label: '新增', parentIndex: index, subtreeSize: 1 })
        updated.splice(expectedIndex, 1)
        expect(updated.map((node) => node.label)).toEqual(nodes.map((node) => node.label))
      },
    ),
  )
})

it('配置、注释和标签中的假声明不能切换图表类型，也不能挪动 Tab 的插入位置', async () => {
  await fc.assert(
    fc.property(eol, unit, fc.constantFrom('mindmap', 'flowchart LR', 'graph TD'), (e, indent, fake) => {
      const prefix = [
        '---',
        'title: |',
        indent + fake,
        '---',
        '%% ' + fake,
        '%%{init: {',
        '  "theme": "base"',
        '}}%%',
        '',
      ].join(e)
      const chart = prefix + 'flowchart TD' + e + indent + 'A[甲] --> B[乙]' + e + indent + 'B --> C[丙]'
      expect(isMindmapSource(chart)).toBe(false)
      expect(isFlowchartSource(chart)).toBe(true)
      expect(applyDiagramLayout(chart, 'horizontal')).toBe(
        prefix + chart.slice(prefix.length).replace('flowchart TD', 'flowchart LR'),
      )
      expect(insertFlowchartNode(chart, 'rectangle', '下级', 'B')?.source).toBe(
        chart + e + indent + 'B --> newNode1["下级"]',
      )
      const map =
        prefix +
        'mindmap' +
        e +
        indent +
        '根' +
        e +
        indent.repeat(2) +
        'flowchart TD' +
        e +
        indent.repeat(2) +
        '乙'
      expect(isMindmapSource(map)).toBe(true)
      expect(isFlowchartSource(map)).toBe(false)
      expect(labels(map)).toEqual(['根', 'flowchart TD', '乙'])
      const added = insertMindmapNode(map, '新项', 'node_1')!
      expect(labels(added.source)).toEqual(['根', 'flowchart TD', '新项', '乙'])
      expect(added.source.startsWith(prefix)).toBe(true)
      expect(extractMermaidBlocks('mindmap' + e + ' 根' + e + '  - 项目')).toHaveLength(1)
    }),
  )
})

it('多行流程图标签作为整体解析，伪指令、Markdown 列表和示例连线原样保留', async () => {
  await fc.assert(
    fc.property(
      eol,
      fc.constantFrom('mindmap', '- 一项', '> 引用', '%% 注释', 'X --> Y', '### 标题', 'flowchart LR', '---'),
      (e, fake) => {
        const head = 'flowchart TD' + e
        const inner = String.fromCharCode(96) + '行一' + e + fake + e + '行三' + String.fromCharCode(96)
        const node = '  B["' + inner + '"] --> C[乙]'
        const source = head + node + e + '  P --> B'
        expect(extractMermaidBlocks(source)).toHaveLength(1)
        expect(isMindmapSource(source)).toBe(false)
        expect(getFlowchartNodeLabel(source, 'B')).toBe(inner)
        expect(getFlowchartNodeLabel(source, 'C')).toBe('乙')
        expect(getFlowchartNodeLabel(source, 'X')).toBeNull()
        expect(insertFlowchartNode(source, 'rectangle', '下级', 'B')!.source).toBe(
          head + node + e + '  B --> newNode1["下级"]' + e + '  P --> B',
        )
        expect(updateFlowchartNodeLabel(source, 'C', '新文字')).toBe(source.replace('C[乙]', 'C["新文字"]'))
      },
    ),
  )
})

it('导入的折叠计数失真时，显示、展开、插入和移动按实际可见子树定位', async () => {
  await fc.assert(
    fc.property(eol, unit, size, fc.integer({ min: 8, max: 10000 }), (e, u, count, claimed) => {
      const children = Array.from({ length: count }, (_, i) => u + u + '原节点' + i)
      const marker = (source: string) =>
        u +
        u +
        '%% mermaid-image-studio:fold:v1 ' +
        encodeCommentData({ version: 1, source, indent: u, count: claimed })
      const doc = (content: string) =>
        ['mindmap', '根', u + '目标', content, u + '待移动', u + '保持'].join(e)
      const folded = doc(marker(children.join(e)))
      expect(getMindmapFoldedCounts(folded).get(1)).toBe(count)
      expect(getMindmapFoldedCount(folded, 'node_1')).toBe(count)
      expect(toggleMindmapBranch(folded, 1)).toBe(doc(children.join(e)))
      const inserted = insertMindmapNode(folded, '新下级', 'node_1')!
      expect(inserted.nodeIndex).toBe(count + 2)
      const moved = moveMindmapNode(folded, 2, 1)!
      expect(getMindmapNodeStructure(moved)[count + 2]).toMatchObject({ label: '待移动', parentIndex: 1 })
      // A broken import cannot expand a node outside its own subtree.
      const invalid = doc(marker(children.join(e) + e + u + '越级'))
      expect(toggleMindmapBranch(invalid, 1)).toBeNull()
      expect(expandAllMindmapBranches(invalid)).toBe(invalid)
    }),
  )
})

it('非对称节点中的分号和换行仍属于标签，允许从此处 Tab 并保留连线方向', async () => {
  await fc.assert(
    fc.property(eol, fc.constantFrom('中', 'step-1', 'N_2'), fc.boolean(), size, (e, id, compact, n) => {
      const split = compact ? '; ' : e
      const content = '旧;标签' + e + '行'.repeat(n)
      const source = 'flowchart TD' + split + 'P --> ' + id + '>' + content + '] --> B' + split + 'B --> C'
      expect(getFlowchartNodeLabel(source, id)).toBe(content)
      expect(getFlowchartParentNodeIds(source, id)).toEqual(['P'])
      expect(getFlowchartParentNodeIds(source, 'B')).toEqual([id])
      expect(getFlowchartParentNodeIds(source, 'C')).toEqual(['B'])
      expect(updateFlowchartNodeLabel(source, id, '改名')).toBe(source.replace(content, '"改名"'))
      const inserted = insertFlowchartNode(source, 'rectangle', '子节点', id)!
      expect(getFlowchartParentNodeIds(inserted.source, inserted.nodeId)).toEqual([id])
    }),
  )
})

it('图表可视化改字只做一次实体转换，路径、引号、字面实体和注释不会吞掉相邻节点', async () => {
  const token = fc.constantFrom(
    '&',
    '&lt;',
    '&quot;',
    '&#34;',
    '&#x22;',
    '#35;',
    '#38;',
    '#92;',
    '#93;',
    '\\',
    '\\n',
    '\n',
    '<br/>',
    '[预算](一)',
    '“价格”',
    '"',
    '%%',
    '😀',
    '|',
  )
  await fc.assert(
    fc.property(fc.array(token, { maxLength: 14 }), eol, (tokens, e) => {
      const text = '改名' + tokens.join('') + '末\\'
      const flow = 'flowchart TD' + e + 'A --> B[乙]' + e + 'B --> C'
      const edited = updateFlowchartNodeLabel(flow, 'B', text)!
      expect(getFlowchartNodeLabel(edited, 'B')).toBe(text)
      expect(getFlowchartParentNodeIds(edited, 'C')).toEqual(['B'])
      const edge = { fromNodeId: 'A', toNodeId: 'B' }
      const changed = updateFlowchartEdgeLabel(edited, edge, text)!
      expect(getFlowchartEdgeLabel(changed, edge)).toBe(text)
      expect(getFlowchartNodeLabel(changed, 'B')).toBe(text)
      const map = 'mindmap' + e + ' 根' + e + '  甲' + e + '  乙'
      const fresh = insertMindmapNode(map, 'rectangle', text, 1)!
      expect(labels(fresh.source)).toEqual(['根', '甲', text, '乙'])
    }),
    { numRuns: 500 },
  )
})

it('边文字中的大于号和分号不能遮住下一行的节点', async () => {
  await fc.assert(
    fc.property(eol, fc.constantFrom('-- 1>2 -->', '-->|a>b;c|', '-->|"a>b;c|d"|', '==>', '-->'), (e, op) => {
      const source = 'flowchart LR' + e + 'A ' + op + ' B' + e + 'B --> C[结束]'
      expect(getFlowchartParentNodeIds(source, 'B')).toEqual(['A'])
      expect(getFlowchartNodeLabel(source, 'C')).toBe('结束')
    }),
  )
})

it('按 Tab、手动排序或删除时，按序号设置的连线颜色仍属于原来的边', async () => {
  await fc.assert(
    fc.property(eol, fc.integer({ min: 3, max: 12 }), fc.nat(), fc.nat(), (e, n, a, b) => {
      const branches = Array.from({ length: n }, (_, i) => 'N' + i)
      const selected = branches[a % n]
      const target = branches[((a % n) + 1 + (b % (n - 1))) % n]
      const edges = branches.map((id) => 'P --> ' + id).concat(['N0 --> Z', 'Z --> P'])
      const styles = edges.map((_, i) => 'linkStyle ' + i + ' stroke:#' + (100 + i))
      const source = ['flowchart TD', ...edges, ...styles, 'linkStyle default stroke-width:2px'].join(e)
      const check = (next: string) => {
        const rows = next.split(e)
        const remaining = rows.filter((row) => row.includes('-->'))
        for (const [i, edge] of edges.entries()) {
          const index = remaining.indexOf(edge)
          const match = rows.find((row) => row.endsWith(' stroke:#' + (100 + i)))
          expect(match).toBe(index < 0 ? undefined : styles[i].replace(' ' + i + ' ', ' ' + index + ' '))
        }
        expect(rows.at(-1)).toBe('linkStyle default stroke-width:2px')
      }
      check(insertFlowchartNode(source, 'rectangle', '子节点', selected)!.source)
      check(insertFlowchartEdge(source, selected, target)!)
      check(reorderFlowchartNode(source, selected, target)!)
      check(deleteFlowchartEdge(source, 'P', selected)!)
      check(deleteFlowchartNodes(source, [selected, target])!)
    }),
  )
})

it('分号、组合边和平行边的多条样式按实际出现序号变更，删除最后一条时清理样式', async () => {
  await fc.assert(
    fc.property(eol, fc.integer({ min: 0, max: 2 }), (e, occurrence) => {
      const graph = 'flowchart TD; A & B --> C & D; B --> C; B --> C'
      const source = [
        graph,
        '  linkStyle 0,1,2,4,5 stroke:red %% 说明',
        'linkStyle 3 stroke:green',
        'linkStyle 5 stroke:blue',
      ].join(e)
      const next = deleteFlowchartNodes(source, ['B'])!
      expect(next).toBe(['flowchart TD; A --> C & D; C; C', '  linkStyle 0,1 stroke:red %% 说明', ''].join(e))
      const edge = deleteFlowchartEdge(source, 'B', 'C', occurrence)
      if (!occurrence) {
        expect(edge).toBeNull()
        return
      }
      expect(edge).toContain('linkStyle 0,1,2,4 stroke:red %% 说明')
      expect(edge).toContain('linkStyle 3 stroke:green')
      expect(edge!.includes('linkStyle 4 stroke:blue')).toBe(occurrence === 1)
      expect(edge).not.toContain('linkStyle 5 ')
    }),
  )
})

it('正反斜边组合都可添加子节点和修改标签，不改变原形状和后续节点', async () => {
  await fc.assert(
    fc.property(
      eol,
      fc.constantFrom('/', '\\'),
      fc.constantFrom('/', '\\'),
      word,
      (e, left, right, label) => {
        const source = ['flowchart TD', 'P --> A[' + left + '原文' + right + '] --> B[下游]', 'B --> C'].join(
          e,
        )
        expect(getFlowchartNodeLabel(source, 'A')).toBe('原文')
        expect(getFlowchartNodeLabel(source, 'B')).toBe('下游')
        const changed = updateFlowchartNodeLabel(source, 'A', label)!
        expect(changed.startsWith('flowchart TD' + e + 'P --> A[' + left + '"')).toBe(true)
        expect(changed.endsWith('"' + right + '] --> B[下游]' + e + 'B --> C')).toBe(true)
        expect(getFlowchartNodeLabel(changed, 'A')).toBe(label)
        const inserted = insertFlowchartNode(changed, 'rectangle', '子节点', 'A')!
        expect(getFlowchartParentNodeIds(inserted.source, inserted.nodeId)).toEqual(['A'])
        expect(getFlowchartParentNodeIds(inserted.source, 'B')).toEqual(['A'])
      },
    ),
  )
})

it('多个比较符不会把后续连线、同一行的非对称节点及换行误读为标签', async () => {
  await fc.assert(
    fc.property(eol, fc.integer({ min: 2, max: 12 }), (e, n) => {
      const expression = Array.from({ length: n }, (_, i) => String(n - i)).join('>')
      const source = ['flowchart TD', 'A -- ' + expression + ' --> B; B --> C>测试;标签]', 'D[下游]'].join(e)
      expect(getFlowchartNodeLabel(source, 'C')).toBe('测试;标签')
      expect(getFlowchartNodeLabel(source, 'D')).toBe('下游')
      expect(getFlowchartEdgeLabel(source, { fromNodeId: 'A', toNodeId: 'B' })).toBe(expression)
    }),
  )
})
