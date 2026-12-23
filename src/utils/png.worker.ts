// The input is already rasterised. Keep Mermaid, fonts and SVG decoding on
// the page, and let the browser encode the same pixels off the UI thread.
self.onmessage = async ({ data: { id, image, alpha } }) => {
  try {
    const canvas = new OffscreenCanvas(image.width, image.height)
    canvas.getContext('bitmaprenderer', { alpha })!.transferFromImageBitmap(image)
    self.postMessage({ id, blob: await canvas.convertToBlob() })
  } catch { self.postMessage({ id }) }
  finally { image.close() }
}
