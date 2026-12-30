import { chromium, firefox, webkit } from 'playwright-core'

export function launch() {
  const { STUDIO_BROWSER: channel = 'chrome', STUDIO_EXECUTABLE: executablePath } = process.env
  if (channel === 'firefox') return firefox.launch({ executablePath })
  if (channel === 'webkit') return webkit.launch({ executablePath })
  return chromium.launch(executablePath ? { executablePath } : { channel })
}

// A cold Vite server can spend several seconds compiling modules on Windows.
// Keep the short interaction budget for the actual editor, including reloads.
export async function openStudio(page, url = process.env.STUDIO_URL || 'http://localhost:5173') {
  await page.goto(url)
  page.setDefaultTimeout(6000)
}
