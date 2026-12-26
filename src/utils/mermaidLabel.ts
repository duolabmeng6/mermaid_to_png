// The same escaping must survive the Mermaid parser and SVG rendering.
// Mermaid treats #name; as an entity and a literal backslash-n as a break.
export function encodeLabel(text: string, mindmap = false): string {
  const encoded = text.replace(/\r\n?|\n|[&"<>\\]|#(?=\w+;)/g, (token, offset) => {
    switch (token) {
      case '&':
        return /^#?\w+;/.test(text.slice(offset + 1)) ? '#38;' : '&amp;'
      case '"':
        return '&quot;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '#':
        return '#35;'
      case '\\':
        return '#92;'
      default:
        return '<br/>'
    }
  })
  // A Markdown link is discarded by the SVG mindmap renderer. Keep the
  // literal text in visual edits, including the brackets and parentheses.
  return mindmap ? encoded.replace(/\](?=\()/g, '#93;') : encoded
}

export function decodeLabel(text: string): string {
  const trimmed = text.trim()
  const value =
    trimmed.length > 1 && trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed.slice(1, -1) : trimmed
  if (!/[&<#]/.test(value)) return value
  // Decode once. Replacements such as &amp;lt; must remain literal &lt;.
  return value.replace(
    /<br\s*\/?\s*>|&(?:amp|lt|gt|quot);|&#(x[\da-f]+|\d+);|#(34|35|37|38|91|92|93|96|124);/gi,
    (entity, html?: string, mermaid?: string) => {
      if (mermaid) return String.fromCharCode(Number(mermaid))
      if (html) {
        const point = Number(html[0].toLowerCase() === 'x' ? '0' + html : html)
        return point <= 0x10ffff ? String.fromCodePoint(point) : entity
      }
      switch (entity.toLowerCase()) {
        case '&amp;':
          return '&'
        case '&quot;':
          return '"'
        case '&lt;':
          return '<'
        case '&gt;':
          return '>'
        default:
          return '\n'
      }
    },
  )
}

export function isEscaped(source: string, index: number): boolean {
  let start = index
  while (start && source[start - 1] === '\\') start--
  return (index - start) % 2 === 1
}
