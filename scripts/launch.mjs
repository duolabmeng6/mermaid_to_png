import { chromium, firefox } from 'playwright-core'

export function launch() {
  const { STUDIO_BROWSER: channel = 'chrome', STUDIO_EXECUTABLE: executablePath } = process.env
  if (channel === 'firefox') return firefox.launch({ executablePath })
  return chromium.launch(executablePath ? { executablePath } : { channel })
}
