import { describe, expect, it } from 'vitest'
import { configTime, fileTime, linkedTime, modifiedAt, pickerTime, revisionTime, syncClock, syncTime } from './documentTime'

describe('文档与下载的本地时间', () => {
  it('日期补零、时分秒和文件名与原来一致', () => {
    const d = new Date(2024, 1, 9, 0, 4, 5)
    expect(fileTime(d)).toBe('2024-02-09 00-04-05')
    expect(fileTime(d, true)).toBe('20240209-000405')
    expect(syncClock(d.getTime())).toBe('00:04')
    expect(modifiedAt(d.toISOString())).toBe('2024年2月9日 00:04')
    expect(pickerTime(d.toISOString())).toBe('2024/02/09 00:04')
    expect(modifiedAt('invalid')).toBe('—')
  })

  it('按本机时区处理跨年、闰日和夏令时前后，不截取服务端日期', () => {
    const cases: [typeof modifiedAt, Intl.DateTimeFormatOptions?][] = [
      [syncTime, { month: 'short', day: 'numeric', second: '2-digit', hour: '2-digit', minute: '2-digit' }],
      [syncClock, { hour: '2-digit', minute: '2-digit' }],
      [modifiedAt, { dateStyle: 'medium', timeStyle: 'short' }],
      [revisionTime, { dateStyle: 'medium', timeStyle: 'medium' }],
      [pickerTime, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }],
      [linkedTime], [configTime, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }],
    ]
    for (const [format, options] of cases) {
      for (const value of [0, '2027-01-01T00:12:34+05:45', '2024-02-29T15:59:59Z', '2025-03-09T06:59:59Z',
        '2025-03-09T07:00:01Z', '2025-10-26T01:00:01Z']) {
        expect(format(value)).toBe(new Date(value).toLocaleString('zh-CN', options))
      }
    }
  })
})
