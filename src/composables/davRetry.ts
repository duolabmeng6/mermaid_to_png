import { computed, shallowRef } from 'vue'

// One countdown per directory, even when several documents fail together.
// Recompute from the deadline so background tab throttling never stretches
// a one-minute delay into dozens of one-minute ticks.
export function createDavRetry(probe: () => void) {
  const seconds = shallowRef<number>()
  const active = computed(() => seconds.value !== undefined)
  const limited = shallowRef(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let due = 0
  let earliest = 0
  let delay = 3000
  let recoveredAt = -Infinity

  function pause() { clearTimeout(timer) }
  function tick() {
    pause()
    const now = Date.now()
    limited.value = earliest > now
    const left = Math.max(0, due - now)
    seconds.value = Math.ceil(left / 1000)
    if (left) timer = setTimeout(tick, Math.min(left, 1000))
    else probe()
  }
  function schedule(minimum = 0) {
    const now = Date.now()
    earliest = Math.max(earliest, now + minimum)
    if (due <= now) {
      // A successful PROPFIND can be followed by another failed document
      // request. Preserve backoff until the service has been stable.
      if (!active.value && now - recoveredAt >= 60_000) delay = 3000
      due = now + delay
      delay = Math.min(60_000, delay * 2)
    }
    due = Math.max(due, earliest)
    tick()
  }
  function resume() {
    if (!active.value) return
    due = earliest
    tick()
  }
  function clear(recovered = false) {
    pause()
    recoveredAt = recovered && active.value ? Date.now() : -Infinity
    seconds.value = undefined
    limited.value = false
    due = earliest = 0
  }
  return { active, seconds, limited, schedule, resume, pause, clear }
}
