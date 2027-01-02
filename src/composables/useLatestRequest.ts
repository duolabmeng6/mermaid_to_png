import { onScopeDispose, shallowRef } from 'vue'

// For replaceable reads and previews only. Writes must settle before another write starts.
export function useLatestRequest<S>(idle: S) {
  const pending = shallowRef<S>(idle)
  let current: AbortController | undefined
  function cancel() {
    current?.abort()
    current = undefined
    pending.value = idle
  }
  onScopeDispose(cancel)

  async function run<T>(status: S, request: (signal: AbortSignal) => Promise<T>,
    fail: (cause: unknown) => void, accept?: (value: T) => void) {
    current?.abort()
    const { signal } = current = new AbortController()
    pending.value = status
    try {
      const result = await request(signal)
      if (!signal.aborted) accept?.(result)
    } catch (cause) {
      if (!signal.aborted) fail(cause)
    } finally {
      if (!signal.aborted) {
        current = undefined
        pending.value = idle
      }
    }
  }

  return { pending, cancel, run }
}
