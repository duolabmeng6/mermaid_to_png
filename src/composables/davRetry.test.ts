import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDavRetry } from './davRetry'

describe('WebDAV 自动重连', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('持续失败逐步放慢到每分钟一次，成功后停止', () => {
    const probe = vi.fn()
    const retry = createDavRetry(probe)
    for (const delay of [3, 6, 12, 24, 48, 60, 60, 60]) {
      retry.schedule()
      expect(retry.seconds.value).toBe(delay)
      vi.advanceTimersByTime(delay * 1000 - 1)
      expect(probe).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(probe).toHaveBeenCalledTimes(1)
      probe.mockClear()
    }
    retry.clear(true)
    expect(retry.active.value).toBe(false)
    vi.advanceTimersByTime(600_000)
    expect(probe).not.toHaveBeenCalled()
    retry.schedule()
    expect(retry.seconds.value).toBe(3)
  })

  it('多个文档一起报错不推迟首次重连，也不并行重试', () => {
    const probe = vi.fn()
    const retry = createDavRetry(probe)
    for (let i = 0; i < 30; i++) {
      retry.schedule()
      vi.advanceTimersByTime(100)
    }
    expect(probe).toHaveBeenCalledTimes(1)
    retry.schedule()
    expect(retry.seconds.value).toBe(6)
    retry.resume()
    expect(probe).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(15_000)
    expect(probe).toHaveBeenCalledTimes(2)
  })

  it('目录恢复但文件服务仍不可用时保留退避时间，断开后清零', () => {
    const retry = createDavRetry(vi.fn())
    retry.schedule()
    vi.advanceTimersByTime(3000)
    retry.clear(true)
    retry.schedule()
    expect(retry.seconds.value).toBe(6)
    retry.clear()
    retry.schedule()
    expect(retry.seconds.value).toBe(3)
  })

  it('离线暂停计时，恢复联网与立即重连都遵守服务端的等待时间', () => {
    const probe = vi.fn()
    const retry = createDavRetry(probe)
    retry.schedule()
    retry.schedule(85_000)
    expect(retry.limited.value).toBe(true)
    retry.pause()
    vi.advanceTimersByTime(80_000)
    retry.resume()
    expect(retry.seconds.value).toBe(5)
    retry.resume()
    vi.advanceTimersByTime(4999)
    expect(probe).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(retry.limited.value).toBe(false)
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it('断网很久仍不会轮询，重新联网后马上试一次，手动停止后不再触发', () => {
    const probe = vi.fn()
    const retry = createDavRetry(probe)
    retry.schedule()
    retry.pause()
    vi.advanceTimersByTime(600_000)
    expect(probe).not.toHaveBeenCalled()
    retry.resume()
    expect(probe).toHaveBeenCalledTimes(1)
    retry.schedule()
    retry.clear()
    retry.resume()
    vi.advanceTimersByTime(600_000)
    expect(probe).toHaveBeenCalledTimes(1)
  })
})
