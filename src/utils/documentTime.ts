// Fixed Chinese labels share the same local calendar and 24-hour clock.
// Parse the instant before reading its fields so offsets and DST are respected.
const pad = (n: number) => String(n).padStart(2, '0')
const clock = (d: Date) => pad(d.getHours()) + ':' + pad(d.getMinutes())
const time = (d: Date) => clock(d) + ':' + pad(d.getSeconds())
const day = (d: Date) => (d.getMonth() + 1) + '月' + d.getDate() + '日'
const date = (d: Date) => d.getFullYear() + '年' + day(d)
const shortDay = (d: Date) => (d.getMonth() + 1) + '/' + d.getDate()
const numericDay = (d: Date) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())]
const format = (label: (d: Date) => string) => (value: string | number) => {
  const d = new Date(value)
  return Number.isFinite(d.getTime()) ? label(d) : '—'
}

export const syncClock = format(clock)
export const syncTime = format(d => day(d) + ' ' + time(d))
export const modifiedAt = format(d => date(d) + ' ' + clock(d))
export const revisionTime = format(d => date(d) + ' ' + time(d))
export const pickerTime = format(d => numericDay(d).join('/') + ' ' + clock(d))
export const linkedTime = format(d => d.getFullYear() + '/' + shortDay(d) + ' ' + time(d))
export const configTime = format(d => shortDay(d) + ' ' + clock(d))

export function fileTime(d: Date, compact = false) {
  return numericDay(d).join(compact ? '' : '-') + (compact ? '-' : ' ') + time(d).replaceAll(':', compact ? '' : '-')
}
