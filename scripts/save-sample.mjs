// Existing-library scenarios need a real saved document. First-visit tests skip this step.
export async function saveSample(page) {
  const badge = page.locator('.save-status').first()
  await badge.waitFor()
  if (!(await badge.innerText()).includes('示例 · 修改后自动保存')) return
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => !!localStorage.getItem('mermaid-image-studio:documents:v1'))
}
