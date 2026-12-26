// A spreadsheet or rich-text selection can also offer a bitmap. Keep text paste intact.
export function pastedImage(event: ClipboardEvent) {
  const data = event.clipboardData
  if (!data || data.files.length !== 1 || data.getData('text/plain').trim()) return
  const file = data.files[0]
  if (!/^image\/(?:png|jpeg|webp)$/i.test(file.type)) return
  event.preventDefault()
  return file
}
