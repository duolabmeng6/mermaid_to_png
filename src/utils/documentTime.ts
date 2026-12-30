// Dialogs and transient rows share formatters without loading locale data on startup.
function formatter(options: Intl.DateTimeFormatOptions) {
  let format: Intl.DateTimeFormat
  return (value: string | number) =>
    (format ??= new Intl.DateTimeFormat('zh-CN', { hour12: false, ...options })).format(new Date(value))
}

export const syncTime = formatter({ month: 'short', day: 'numeric', second: '2-digit', hour: '2-digit', minute: '2-digit' })
export const syncClock = formatter({ hour: '2-digit', minute: '2-digit' })
export const modifiedAt = formatter({ dateStyle: 'medium', timeStyle: 'short' })
export const revisionTime = formatter({ dateStyle: 'medium', timeStyle: 'medium' })
export const pickerTime = formatter({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', })
