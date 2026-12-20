import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { closeFence, editedDiagramIndex, extractMermaidBlocks, retainedDiagramIndex, scanMermaid } from './extractMermaidBlocks'

describe('extractMermaidBlocks', () => {
  it('将纯 Mermaid 源码回退为单张图', () => {
    expect(extractMermaidBlocks('\nflowchart LR\n  A --> B\n')).toMatchObject([
      {
        title: null,
        code: 'flowchart LR\n  A --> B',
        startLine: 2,
      },
    ])
  })

  it('提取多个 Mermaid 围栏并使用最近的 Markdown 标题', () => {
    const source = [
      '# 总览',
      '正文',
      '  ```MerMaid   ',
      'flowchart LR',
      '  A --> B',
      '  ```',
      '',
      '### 第二张 ###',
      '~~~mermaid\t',
      'sequenceDiagram',
      '  A->>B: 请求',
      '~~~',
    ].join('\n')

    expect(extractMermaidBlocks(source)).toMatchObject([
      {
        title: '总览',
        code: 'flowchart LR\n  A --> B',
        startLine: 4,
      },
      {
        title: '第二张',
        code: 'sequenceDiagram\n  A->>B: 请求',
        startLine: 10,
      },
    ])
  })

  it('没有标题时保留空标题，并忽略空 Mermaid 块', () => {
    const source = ['```mermaid', '   ', '```', '```mermaid', 'graph TD', '```'].join('\n')

    expect(extractMermaidBlocks(source)).toMatchObject([{ title: null, code: 'graph TD', startLine: 5 }])
  })

  it('未闭合的 Mermaid 围栏不提取', () => {
    expect(extractMermaidBlocks('```mermaid\nflowchart LR\nA --> B')).toEqual([])
  })

  it('存在其他 fenced code 但没有 Mermaid 时返回空数组', () => {
    expect(extractMermaidBlocks('```ts\nconst value = 1\n```')).toEqual([])
  })

  it('明显是 Markdown 且没有 Mermaid 块时返回空数组', () => {
    expect(extractMermaidBlocks('# 文档标题\n\n- 第一项\n- 第二项')).toEqual([])
  })

  it('围栏类型和长度必须匹配才会闭合', () => {
    const source = ['````mermaid', 'graph TD', '```', '~~~', '````'].join('\n')

    expect(extractMermaidBlocks(source)).toMatchObject([
      { title: null, code: 'graph TD\n```\n~~~', startLine: 2 },
    ])
  })

  it('不会把普通代码围栏里的标题当作 Mermaid 标题', () => {
    const source = ['```md', '# 伪标题', '```', '```mermaid', 'graph TD', '```'].join('\n')

    expect(extractMermaidBlocks(source)[0]?.title).toBeNull()
  })

  it('记录 Mermaid 代码在 CRLF 原文中的精确字符范围', () => {
    const source = '# 第一张\r\n```mermaid\r\n\r\nflowchart LR\r\n  A --> B\r\n\r\n```\r\n'
    const block = extractMermaidBlocks(source)[0]

    expect(block.code).toBe('flowchart LR\n  A --> B')
    expect(source.slice(block.startOffset, block.endOffset)).toBe('flowchart LR\r\n  A --> B')
  })
})

const eol = fc.constantFrom('\n', '\r', '\r\n')

it('纯图表前的 YAML 保留在源码内，Markdown 的分隔线和空配置不会成为图', async () => {
  await fc.assert(
    fc.property(
      eol,
      fc.integer({ min: 0, max: 4 }),
      fc.constantFrom('flowchart TD', 'mindmap', 'sequenceDiagram'),
      (newline, blanks, header) => {
        const lines = ['---', 'config:', '  layout: dagre', '---']
        const prefix = '\uFEFF' + newline.repeat(blanks)
        const yaml = lines.join(newline) + newline
        const source = prefix + yaml + header + newline
        expect(extractMermaidBlocks(source)).toEqual([
          {
            title: null,
            code: [...lines, header].join('\n'),
            startLine: blanks + 1,
            startOffset: prefix.length,
            endOffset: source.length - newline.length,
          },
        ])
        for (const rest of ['', '# 说明', '- 列表', '---'])
          expect(extractMermaidBlocks(prefix + yaml + rest)).toEqual([])
      },
    ),
  )
})

it('混合换行和不同长度的围栏按开闭配对，仅提取完整图，标题和偏移来自原文', async () => {
  const fence = fc.record({
    repeat: fc.integer({ min: 3, max: 8 }),
    tilde: fc.boolean(),
    isDiagram: fc.boolean(),
    before: eol,
    inside: eol,
    after: eol,
    blanks: fc.nat(5),
  })
  await fc.assert(
    fc.property(fc.array(fence, { maxLength: 20 }), (entries) => {
      let doc = ''
      const expected = []
      for (const [i, { repeat, tilde, isDiagram, before, inside, after, blanks }] of entries.entries()) {
        const marker = (tilde ? '~' : String.fromCharCode(96)).repeat(repeat)
        const language = isDiagram ? 'mErMaId' : 'js'
        doc +=
          '  ### 标题 ' +
          i +
          ' ###' +
          before +
          marker +
          ' ' +
          language +
          '  ' +
          inside +
          inside.repeat(blanks) +
          '  '
        const code = 'graph TD' + inside + ' A --> B' + i
        if (isDiagram)
          expected.push({
            title: '标题 ' + i,
            code: code.replace(inside, '\n'),
            startLine: doc.split(/\r\n?|\n/).length,
            startOffset: doc.length,
            endOffset: doc.length + code.length,
          })
        doc += code + '  ' + after + ' ' + marker + marker + ' ' + before
      }
      expect(extractMermaidBlocks(doc + '~~~mermaid\nflowchart TD')).toEqual(expected)
    }),
  )
})

it('图块前后大量空白字符不会改变原始位置', () => {
  const spaces = ' '.repeat(100_000)
  const prefix = '~~~mermaid\n' + spaces + '\n' + spaces
  const code = 'graph LR\n' + spaces + 'A --> B'
  expect(extractMermaidBlocks(prefix + code + spaces + '\n~~~')).toEqual([
    {
      title: null,
      code,
      startLine: 3,
      startOffset: prefix.length,
      endOffset: prefix.length + code.length,
    },
  ])
})

const diagrams = (ids: number[], sameTitle = false, sameCode = false) =>
  extractMermaidBlocks(
    ids
      .map(
        (id) =>
          '# 主题 ' +
          (sameTitle ? '' : id) +
          '\n~~~mermaid\nflowchart TD\nP --> B[图' +
          (sameCode ? '' : id) +
          ']\n~~~\n',
      )
      .join(''),
  )

it('对任意图块插入、删除和重排，跟随可唯一识别的当前图块，删除当前项时索引仍然合法', async () => {
  await fc.assert(
    fc.property(
      fc.uniqueArray(fc.nat(1000), { minLength: 2, maxLength: 16 }),
      fc.nat(),
      fc.nat(),
      fc.boolean(),
      (ids, offset, where, sameTitle) => {
        const index = offset % ids.length
        const selected = ids[index]
        const others = ids
          .filter((id) => id !== selected)
          .reverse()
          .slice(where % ids.length)
        const reordered = [1100, ...others, 1200]
        reordered.splice(where % (reordered.length + 1), 0, selected)
        const blocks = (list: number[]) => diagrams(list, sameTitle, !sameTitle)
        const first = blocks(ids)
        const second = blocks(reordered)
        const next = retainedDiagramIndex(first, second, index)
        expect(reordered[next]).toBe(selected)
        expect(retainedDiagramIndex(second, first, next)).toBe(index)
        expect(retainedDiagramIndex(first, blocks(others), index)).toBe(
          Math.min(index, Math.max(0, others.length - 1)),
        )
      },
    ),
  )
})

it('同名同内容的图中修改任意一张时不会跳到其他副本，可逆向撤销', async () => {
  await fc.assert(
    fc.property(fc.integer({ min: 2, max: 30 }), fc.nat(), (count, offset) => {
      const ids = Array(count).fill(1)
      const index = offset % count
      const before = diagrams(ids)
      ids[index] = 2
      const next = diagrams(ids)
      expect(retainedDiagramIndex(before, next, index)).toBe(index)
      expect(retainedDiagramIndex(next, before, index)).toBe(index)
    }),
  )
})

it('以图类型单词开头的普通说明不应吞掉后面的 Markdown 图块', async () => {
  await fc.assert(
    fc.property(
      eol,
      fc.constantFrom('graph', 'flowchart', 'flowchart-elk', 'mindmap', 'classDiagram', 'sequenceDiagram'),
      fc.nat(9),
      (e, type, n) => {
        const prefix = [type + ' discussion ' + n, '# 正文', '~~~mermaid', ''].join(e)
        const code = 'flowchart TD' + e + 'A --> B'
        expect(extractMermaidBlocks(prefix + code + e + '~~~')).toEqual([
          {
            title: '正文',
            code: 'flowchart TD\nA --> B',
            startLine: 4,
            startOffset: prefix.length,
            endOffset: prefix.length + code.length,
          },
        ])
      },
    ),
  )
})

it('长围栏内的短围栏与大段文字不能截断图块或改变源码偏移', () => {
  fc.assert(fc.property(
    eol, fc.constantFrom('`', '~'), fc.integer({ min: 4, max: 256 }),
    fc.integer({ min: 0, max: 50000 }),
    (line, marker, width, count) => {
      const fence = marker.repeat(width)
      const short = fence.slice(1)
      const prefix = ['# 脑图', '文本'.repeat(count), fence + 'mermaid', ''].join(line)
      const source = ['flowchart TD', 'A["`内容', short, '`"]'].join(line)
      const full = prefix + source + line + fence
      const blocks = extractMermaidBlocks(full)
      expect(blocks).toHaveLength(1)
      expect(full.slice(blocks[0].startOffset, blocks[0].endOffset)).toBe(source)
      expect(blocks[0].startLine).toBe(4)
    },
  ), { seed: 4102, numRuns: 40 })
})

describe('编辑位置跟随实际图块', () => {
  it('含表情和混合换行时仍能定位，正文和整篇替换不改变预览', () => {
    fc.assert(fc.property(fc.array(fc.constantFrom('\r\n', '\r', '\n'), { minLength: 15, maxLength: 15 }), rows => {
      const text = ['一', '~~~mermaid', 'graph LR', 'A --> B', '~~~', '二 🎨', '~~~mermaid', 'graph LR',
        'C --> D', '~~~', '三', '~~~mermaid', 'graph LR', 'E --> F', '~~~']
        .map((line, i) => line + rows[i]).join('')
      const blocks = extractMermaidBlocks(text)
      const lf = text.replace(/\r\n?/g, '\n')
      expect(editedDiagramIndex(text, blocks)).toBe(-1)
      expect(editedDiagramIndex(text, blocks, lf.indexOf('🎨'))).toBe(-1)
      for (const [i, label] of ['B', 'D', 'F'].entries()) {
        expect(editedDiagramIndex(text, blocks, lf.indexOf(label) + 1)).toBe(i)
      }
    }))
  })
})

describe('未结束的 Mermaid 代码块', () => {
  it('反馈开头行，补齐同长度标记和原有行尾，不改变已有的图块', () => {
    fc.assert(fc.property(fc.constantFrom('~', String.fromCharCode(96)), fc.integer({ min: 3, max: 8 }),
      fc.constantFrom('\r\n', '\r', '\n'), fc.boolean(), (char, count, eol, trailing) => {
        const marker = char.repeat(count)
        const first = ['# 标题', '~~~mermaid', 'graph TD', '~~~']
        const source = [...first, '', '# 第二张', '   ' + marker + 'Mermaid ', 'graph TD', 'A --> B'].join(eol) +
          (trailing ? eol : '')
        const { blocks, open } = scanMermaid(source)
        expect(blocks).toHaveLength(1)
        expect(open).toEqual({ marker, line: 7 })
        const fixed = closeFence(source, open!)
        expect(fixed).toBe(source + (trailing ? '' : eol) + marker)
        expect(scanMermaid(fixed).open).toBeUndefined()
        expect(extractMermaidBlocks(fixed)).toMatchObject([blocks[0], { title: '第二张', code: 'graph TD\nA --> B' }])
      }))
  })
  it('普通围栏内的示例、常规正文和原生源码中的标记不告警', () => {
    expect(scanMermaid('~~~md\n~~~mermaid\ngraph TD\n~~~').open).toBeUndefined()
    expect(scanMermaid('# 示例\n~~~js\nlet n = 1').open).toBeUndefined()
    expect(scanMermaid('flowchart TD\nA["\n~~~mermaid\n"]').open).toBeUndefined()
    expect(scanMermaid('~~~~mermaid\ngraph TD\n~~~').open?.marker).toBe('~~~~')
  })
})
