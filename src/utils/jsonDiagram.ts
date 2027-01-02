interface Row { key: string; value: string; line: number; range?: string; child?: Card }
interface Card { size: number; rows: Row[]; height: number; span: number; width: number; column: number; title?: string; line: number }

const step = 34
const gap = 24
const escape = (s: string) => s.replace(/[\uD800-\uDFFF\uFFFE\uFFFF]/gu, '�').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const short = (s: string) => {
  const chars = Array.from(s.replace(/[\x00-\x1f]/g, ' '))
  return chars.length > 36 ? chars.slice(0, 35).join('') + '…' : chars.join('')
}
const width = (s: string) => Array.from(short(s)).reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 16 : 10), 0)

// Validate with the browser parser. Walk tokens in source order to retain duplicate
// keys, exact numeric literals and the original line of every property.
function parseCards(body: string, prefix: number) {
  const firstLine = 2
  try { JSON.parse(body) } catch (error) {
    const where = String(error).match(/line (\d+)/)
    throw new Error('JSON 格式错误' + (where ? '，第 ' + (firstLine + Number(where[1]) - 1) + ' 行' : '') + '，请检查双引号、逗号和括号。')
  }
  const tokens = body.matchAll(/"(?:\\.|[^"\\])*"|[{}[\]]|[^\s,:[\]{}"]+/g)
  let offset = 0, line = firstLine, count = 0
  function next(): string {
    const match = tokens.next().value!
    for (; offset < match.index; offset++) if (body[offset] === '\n') line++
    return match[0]
  }
  function card(open: string, depth: number, title?: string, start = line): Card {
    if (depth > 32) throw new Error('JSON 嵌套超过 32 层，请选取子对象预览。')
    const rows: Row[] = []
    let column = 50, values = 64, children = 0
    const array = open === '['
    for (let token = next(); token !== ']' && token !== '}'; token = next()) {
      if (++count > 2000) throw new Error('JSON 超过 2000 个字段，请选取子对象预览。')
      const rowLine = line
      const key: string = array ? String(rows.length) : JSON.parse(token)
      const raw = array ? token : next()
      const child = raw === '[' || raw === '{' ? card(raw, depth + 1, key, rowLine) : undefined
      const value = child ? (raw === '[' ? '[' + child.size + ' 项]' : '{' + child.size + ' 个字段}')
        : raw.startsWith('"') ? JSON.parse(raw) || '""' : raw
      if (child) children += child.span + gap
      column = Math.max(column, width(key) + 26)
      values = Math.max(values, width(value) + 26)
      // Source offsets disambiguate repeated keys, escaped strings and identical
      // values on the same line. Never round-trip a number through JS Number.
      const range = child || raw === 'null' ? undefined : (prefix + offset) + ':' + raw.length
      rows.push({ key, value, line: rowLine, child, range })
    }
    const size = rows.length
    if (!size) rows.push({ key: '', value: array ? '[]' : '{}', line: start })
    const height = step * (rows.length + Number(title !== undefined))
    return { size, rows, height, span: Math.max(height, children - gap), column,
      width: Math.max(column + values, width(title ?? '') + 30), title, line: start }
  }
  const open = next()
  if (open !== '[' && open !== '{') throw new Error('请使用 JSON 对象或数组作为根节点。')
  return card(open, 0)
}

export function jsonDiagram(source: string, id: string, dark: boolean, palette?: readonly string[]) {
  const header = /^json[ \t]*\r?\n/i.exec(source)
  if (!header) return
  const root = parseCards(source.slice(header[0].length), header[0].length)
  const ink = dark ? '#eff3ff' : '#202944', paper = palette?.[0] ?? (dark ? '#20283a' : '#fff')
  const rule = dark ? '#414b65' : '#e4e9f4'
  const parts: string[] = []
  let right = 0
  function text(x: number, y: number, value: string, color: string, range?: string) {
    const shown = short(value)
    const tooltip = shown === value ? '' : '<title>' + escape(value.replace(/[\x00-\x1f]/g, ' ')) + '</title>'
    const field = range ? ' data-json-value="' + range + '"' : ''
    return '<text' + field + ' x="' + x + '" y="' + (y + 22) + '" fill="' + color + '">' + tooltip + escape(shown) + '</text>'
  }
  function draw(card: Card, x: number, top: number, depth: number) {
    const y = top + (card.span - card.height) / 2
    const accent = [palette?.[2] ?? '#9e76ee', '#15baa5', '#5399eb', '#df9452'][depth % 4]
    right = Math.max(right, x + card.width)
    parts.push(`<rect x="${x}" y="${y}" width="${card.width}" height="${card.height}" rx="10" fill="${paper}" stroke="${accent}" stroke-width="2"/>`)
    let rowY = y
    if (card.title !== undefined) {
      parts.push(`<g data-json-line="${card.line}" font-weight="bold">${text(x + 12, y, card.title, ink)}</g>`)
      rowY += step
    }
    const span = card.rows.reduce((sum, r) => sum + (r.child ? r.child.span + gap : 0), -gap)
    let childTop = top + (card.span - span) / 2
    for (const row of card.rows) {
      const { child, value } = row
      if (rowY > y) parts.push(`<path d="M${x + 1} ${rowY}h${card.width - 2}" stroke="${rule}"/>`)
      const color = child ? (dark ? '#bac8e0' : '#62708a') : value === 'true' ? (dark ? '#50e7b8' : '#00765c') : ink
      parts.push(`<g data-json-line="${row.line}"><rect x="${x}" y="${rowY}" width="${card.width}" height="${step}" fill="transparent"/>`,
        text(x + 12, rowY, row.key, dark ? '#b6baff' : '#514acf'), text(x + card.column, rowY, value, color, row.range), '</g>')
      if (child) {
        const end = x + card.width, mid = rowY + step / 2, dest = childTop + child.span / 2
        parts.push(`<path data-json-line="${row.line}" d="M${end} ${mid}C${end + 46} ${mid} ${end + 34} ${dest} ${end + 80} ${dest}" stroke="${ink}" fill="none"/>`,
          `<circle cx="${end}" cy="${mid}" r="4" fill="${paper}" stroke="${accent}" stroke-width="2"/>`)
        draw(child, end + 80, childTop, depth + 1)
        childTop += child.span + gap
      }
      rowY += step
    }
  }
  draw(root, 14, 14, 0)
  return `<svg xmlns="http://www.w3.org/2000/svg" id="${id}" viewBox="0 0 ${right + 14} ${root.span + 28}" font-family="Arial, sans-serif" font-size="14">${parts.join('')}</svg>`
}

export function jsonValueEdit(source: string, range: string) {
  const [start, size] = range.split(':').map(Number)
  const raw = source.slice(start, start + size)
  const jsonType = raw.startsWith('"') ? 'string' : /^(true|false)$/.test(raw) ? 'boolean' : 'number'
  if (!raw || raw === 'null') return
  const label = jsonType === 'string' ? JSON.parse(raw) as string : raw
  return { label, jsonType, apply(value: string) {
    if (jsonType === 'string') value = JSON.stringify(value)
    else if (jsonType === 'boolean') {
      value = value === '是' ? 'true' : value === '否' ? 'false' : value.toLowerCase()
      if (value !== 'true' && value !== 'false') return null
    } else if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value)) return null
    return source.slice(0, start) + value + source.slice(start + size)
  } } as const
}

export function editText(source: string, _event: MouseEvent, hit: Element) {
  const anchor = hit.closest('text[data-json-value]')
  if (!anchor || anchor.closest('a')) return
  const edit = jsonValueEdit(source, anchor.getAttribute('data-json-value')!)
  return edit && { original: source, anchor, ...edit }
}
