import { expect, it } from 'vitest'
import { editorSessions, type EditorSnapshot } from './editorSessions'

const snapshot = (value: string): EditorSnapshot =>
  ({ value, scrollTop: 120, scrollLeft: 0, selectionStart: 4, selectionEnd: 5, direction: 'forward' })
const session = { current: snapshot('graph LR'), undo: [snapshot('mindmap')], redo: [], index: 2, views: new Map() }

it('切回的原稿改变过或文档已删除时丢弃本地的撤销栈', () => {
  const cache = editorSessions()
  for (const id of ['a', 'b', 'c']) cache.park(id, session)
  cache.prune(['a', 'b'])
  expect(cache.take('b', 'graph TD')).toBeUndefined()
  expect(cache.take('b', 'graph LR')).toBeUndefined()
  expect(cache.take('c', 'graph LR')).toBeUndefined()
  expect(cache.take('a', 'graph LR')).toEqual(session)
  expect(cache.take('a', 'graph LR')).toBeUndefined()
})

it('限制切走后缓存的文档数和历史内容总量', () => {
  const cache = editorSessions()
  for (let i = 0; i < 9; i++) cache.park(String(i), session)
  expect(cache.take('0', 'graph LR')).toBeUndefined()
  expect(cache.take('1', 'graph LR')).toEqual(session)
  const large = { ...session, undo: [snapshot('x'.repeat(2_000_000))] }
  cache.park('first', large)
  cache.park('second', large)
  expect(cache.take('first', 'graph LR')).toBeUndefined()
  expect(cache.take('second', 'graph LR')).toBe(large)
})
