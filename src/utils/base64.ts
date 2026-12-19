/** Prefer native byte conversion, with a chunked binary-string fallback. */
export function toBase64(bytes: Uint8Array & { toBase64?: () => string }) {
  if (bytes.toBase64) return bytes.toBase64()
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}

export function fromBase64(value: string, maxBytes: number) {
  if (value.length > Math.ceil(maxBytes / 3) * 4) throw new Error('数据过大。')
  const bytes = (Uint8Array as typeof Uint8Array & { fromBase64?: (text: string) => Uint8Array }).fromBase64?.(value)
    ?? Uint8Array.from(atob(value), char => char.charCodeAt(0))
  if (bytes.length > maxBytes) throw new Error('数据过大。')
  return bytes
}
