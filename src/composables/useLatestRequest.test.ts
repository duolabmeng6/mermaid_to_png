import { effectScope } from 'vue'
import { expect, it, vi } from 'vitest'
import { useLatestRequest } from './useLatestRequest'

it('ignores superseded results and errors, even from services that ignore cancellation', async () => {
  const scope = effectScope()
  const { pending, run, cancel } = scope.run(() => useLatestRequest(''))!
  const done = vi.fn(), fail = vi.fn()
  let first!: AbortSignal
  const stale = run('A', async signal => { first = signal; return 'old' }, fail, done)
  const replaced = run('B', async () => { throw new Error('old error') }, fail, done)
  let finish!: (value: string) => void
  const latest = run('C', () => new Promise<string>(resolve => { finish = resolve }), fail, done)
  await Promise.all([stale, replaced])
  expect(first.aborted).toBe(true)
  expect(pending.value).toBe('C')
  expect(done).not.toHaveBeenCalled()
  expect(fail).not.toHaveBeenCalled()
  finish('current')
  await latest
  expect(done).toHaveBeenCalledExactlyOnceWith('current')
  expect(pending.value).toBe('')
  const stopped = run('D', async () => 'discard', fail, done)
  cancel()
  const leaving = run('E', async () => 'gone', fail, done)
  scope.stop()
  await Promise.all([stopped, leaving])
  expect(done).toHaveBeenCalledOnce()
  expect(pending.value).toBe('')
})
