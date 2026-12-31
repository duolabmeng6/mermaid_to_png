self.onmessage = async ({ data: { image, alpha } }) => {
  try {
    const canvas = new OffscreenCanvas(image.width, image.height)
    const ctx = canvas.getContext('bitmaprenderer', { alpha })
    if (!ctx) return
    ctx.transferFromImageBitmap(image)
    self.postMessage(await canvas.convertToBlob())
  } catch { /* The original encoder on the page can finish independently. */ }
  finally { image.close() }
}
