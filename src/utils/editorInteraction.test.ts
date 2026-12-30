import { describe, expect, it, vi } from 'vitest'
import * as fc from 'fast-check'
import {
  whenIdle,
  historyShortcut,
  indentSelection,
  isComposingKey,
  preserveLineEndings,
  resolveHistoryNode,
} from './editorInteraction'
describe('输入法与撤销焦点保护', () => {
  it('组词和转换确认按键均不触发编辑快捷键', () => {
    expect(isComposingKey({ isComposing: true, keyCode: 13 })).toBe(true)
    expect(isComposingKey({ isComposing: false, keyCode: 229 })).toBe(true)
    expect(isComposingKey({ isComposing: false, keyCode: 13 })).toBe(false)
  })
  it('流程图使用稳定 ID，文字撤销后仍可以定位', () => {
    expect(resolveHistoryNode({ id: 'A', label: '新版', mindmap: false }, [{ id: 'A', label: '旧版' }])).toBe(
      'A',
    )
  })
  it('脑图编号改变后按唯一节点文本恢复，不落到继承旧编号的节点', () => {
    expect(
      resolveHistoryNode({ id: 'node_2', label: '目标', mindmap: true }, [
        { id: 'node_2', label: '别的节点' },
        { id: 'node_4', label: '目标' },
      ]),
    ).toBe('node_4')
  })
  it('删除或重名导致无法可靠定位时退回画布', () => {
    const anchor = { id: 'node_2', label: '目标', mindmap: true }
    expect(resolveHistoryNode(anchor, [])).toBeNull()
    expect(
      resolveHistoryNode(anchor, [
        { id: 'node_2', label: '目标' },
        { id: 'node_3', label: '目标' },
      ]),
    ).toBeNull()
  })
})

const sourceText = fc.string({ unit: fc.constantFrom('a', '文', '😄', ' ', '\t', '\n'), maxLength: 100 })
const apply = (text: string, edit: ReturnType<typeof indentSelection>) =>
  text.slice(0, edit.from) + edit.text + text.slice(edit.to)

it('选区缩进后反缩进逐字还原，包含末尾空行和跨行选区，选区方向由浏览器保留', async () => {
  await fc.assert(
    fc.property(sourceText, fc.nat(), fc.nat(), (value, a, b) => {
      if (!value) return
      const start = a % value.length
      const end = start + 1 + (b % (value.length - start))
      const edit = indentSelection(value, start, end, false)
      const shifted = apply(value, edit)
      const affected = value.slice(start, end - 1).split('\n').length
      expect(shifted.length).toBe(value.length + affected * 2)
      expect(shifted.slice(0, edit.from)).toBe(value.slice(0, edit.from))
      const back = indentSelection(shifted, edit.start, edit.end, true)
      expect(apply(shifted, back)).toBe(value)
      expect([back.start, back.end]).toEqual([start, end])
    }),
    { numRuns: 1000 },
  )
})

it('光标 Tab 在原位置插入，反缩进仅删除行首的一个制表符或至多两个空格', async () => {
  await fc.assert(
    fc.property(sourceText, fc.nat(), (value, n) => {
      const index = n % (value.length + 1)
      const tab = indentSelection(value, index, index, false)
      expect(apply(value, tab)).toBe(value.slice(0, index) + '  ' + value.slice(index))
      expect([tab.start, tab.end]).toEqual([index + 2, index + 2])
      const back = indentSelection(value, index, index, true)
      const lines = value.split('\n')
      const row = value.slice(0, index).split('\n').length - 1
      lines[row] = lines[row].replace(/^\t|^  ?/, '')
      expect(apply(value, back)).toBe(lines.join('\n'))
      expect(back.end).toBe(back.start)
      expect(back.start).toBeGreaterThanOrEqual(0)
    }),
  )
})

it('历史快捷键只响应带主修饰键的 Y、Z，输入法和 Alt 组合键均不拦截', async () => {
  const event = fc.record({
    key: fc.constantFrom('y', 'Y', 'z', 'Z', 'Enter', 'Tab'),
    altKey: fc.boolean(),
    shiftKey: fc.boolean(),
    ctrlKey: fc.boolean(),
    metaKey: fc.boolean(),
    keyCode: fc.constantFrom(89, 90, 229),
    isComposing: fc.boolean(),
  })
  await fc.assert(
    fc.property(event, (e) => {
      const valid = !e.isComposing && !e.altKey && e.keyCode !== 229 && (e.metaKey || e.ctrlKey)
      const action =
        /y/i.test(e.key) || (/z/i.test(e.key) && e.shiftKey) ? 'redo' : /z/i.test(e.key) ? 'undo' : null
      expect(historyShortcut(e as KeyboardEvent)).toBe(valid ? action : null)
    }),
  )
})

const lineBreaks = fc.array(fc.constantFrom('\r', '\n', '\r\n'), { minLength: 2, maxLength: 40 })
const normalize = (text: string) => text.replace(/\r\n?/g, '\n')
it('混合换行的源码保留未修改行，缩进和还原不会改写原有换行', async () => {
  await fc.assert(
    fc.property(lineBreaks, fc.nat(), fc.nat(), (endings, n, m) => {
      const rows = endings.map((e, i) => '第' + i + '行' + e)
      const source = rows.join('')
      const modified = n % rows.length
      const changed = rows.map((row, i) => (i === modified ? '  ' + row : row)).join('')
      expect(preserveLineEndings(source, normalize(changed))).toBe(changed)
      const addition = '新增\n'.repeat((m % 6) + 1)
      const before = rows.slice(0, modified).join('')
      const after = rows.slice(modified).join('')
      const value = normalize(before) + addition + normalize(after)
      const actual = preserveLineEndings(source, value)
      expect(actual.startsWith(before)).toBe(true)
      expect(actual.endsWith(after)).toBe(true)
      expect(normalize(actual)).toBe(value)
      expect(preserveLineEndings(actual, normalize(source))).toBe(source)
    }),
  )
})
it('即使编辑使 CR 与 LF 相邻，导出后再读取的行数和文本也不变', async () => {
  await fc.assert(
    fc.property(lineBreaks, sourceText, (endings, edited) => {
      const previous = endings.join('a')
      expect(normalize(preserveLineEndings(previous, edited))).toBe(edited)
      expect(preserveLineEndings(previous, normalize(previous))).toBe(previous)
    }),
    { numRuns: 1000 },
  )
})

it('空闲准备可取消，页面切到后台、省流量和慢网时不下载', () => {
  const work = vi.fn()
  const connection = { effectiveType: '4g', saveData: false }
  const page = { hidden: false }
  let ready: () => void
  const schedule = vi.fn((callback: () => void) => { ready = callback; return 42 })
  const cancel = vi.fn()
  vi.useFakeTimers()
  vi.stubGlobal('window', { requestIdleCallback: schedule, cancelIdleCallback: cancel, setTimeout })
  vi.stubGlobal('navigator', { connection })
  vi.stubGlobal('document', page)
  try {
    whenIdle(work, 350)()
    vi.advanceTimersByTime(400)
    expect(schedule).not.toHaveBeenCalled()
    whenIdle(work)()
    expect(cancel).toHaveBeenCalledWith(42)
    for (const [hidden, saveData, type] of [[true, false, '4g'], [false, true, '4g'], [false, false, 'slow-2g'], [false, false, '2g']] as const) {
      whenIdle(work, 350)
      vi.advanceTimersByTime(350)
      page.hidden = hidden
      Object.assign(connection, { effectiveType: type, saveData })
      ready!()
    }
    expect(work).not.toHaveBeenCalled()
    connection.effectiveType = '4g'
    whenIdle(work)
    ready!()
    expect(work).toHaveBeenCalledOnce()
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
