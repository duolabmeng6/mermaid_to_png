/** Bound both the number of diagrams and retained payload, including the key. */
export class RenderCache<T> {
  private readonly entries = new Map<string, { value: T; bytes: number }>()
  private bytes = 0

  constructor(private maxBytes: number, private maxEntries = 50) {}

  get(key: string) {
    const entry = this.entries.get(key)
    if (!entry) return
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry.value
  }

  set(key: string, value: T, payloadBytes: number) {
    const bytes = key.length * 2 + payloadBytes
    this.remove(key)
    if (bytes > this.maxBytes || this.maxEntries < 1) return
    while (this.bytes + bytes > this.maxBytes || this.entries.size >= this.maxEntries) {
      this.remove(this.entries.keys().next().value!)
    }
    this.entries.set(key, { value, bytes })
    this.bytes += bytes
  }

  clear() {
    this.entries.clear()
    this.bytes = 0
  }

  private remove(key: string) {
    const entry = this.entries.get(key)
    if (entry) {
      this.bytes -= entry.bytes
      this.entries.delete(key)
    }
  }
}
