import { unzipSync } from 'fflate'
import { columnWarning, maxTableLength, readFlowTable, tableFlow, tableHeaders } from './tableFlow'

export interface Workbook {
  names: string[]
  read: (index: number) => string
}

// Limit automatic inspection to a few visible sheets, so a long workbook
// can still be opened without parsing every worksheet.
export function recommendSheet(book: Workbook) {
  let fallback: { index: number; text: string } | undefined
  for (let index = 0; index < Math.min(book.names.length, 6); index++) {
    try {
      const text = book.read(index)
      const table = readFlowTable(text)
      if (columnWarning(table, table.header, table.suggested, book.names[index])) continue
      tableFlow(table)
      if (table.named) return { index, text }
      if (table.rows.length > 1) fallback ??= { index, text }
    } catch { /* Selecting this sheet manually will show its specific error. */ }
  }
  return fallback
}

function parts(bytes: Uint8Array, paths: string[]) {
  const found = new Set<string>()
  let limit = 8 * 1024 * 1024
  try {
    return unzipSync(bytes, { filter(entry) {
      if (!paths.includes(entry.name)) return false
      if (found.has(entry.name) || !entry.originalSize || entry.size > bytes.length ||
          (limit -= entry.originalSize) < 0 || (entry.compression === 0 && entry.size !== entry.originalSize)) throw new Error()
      found.add(entry.name)
      return true
    } })
  } catch { throw new Error('无法读取工作簿，请确认文件未加密，或直接复制表格粘贴。') }
}

function xml(bytes?: Uint8Array) {
  if (!bytes) throw new Error('工作簿缺少必要数据，请重新另存为 .xlsx 文件。')
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  if (/<!\s*(DOCTYPE|ENTITY)|<\?(?!xml\s)/i.test(source)) throw new Error('不支持包含外部声明的工作簿。')
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Excel 内容损坏，无法读取。')
  return doc
}
function elements(parent: XMLDocument | Element, tag: string) {
  return Array.from(parent.getElementsByTagNameNS('*', tag))
}
function richText(item: Element) {
  return elements(item, 't').filter(t => t.parentElement?.localName !== 'rPh').map(t => t.textContent).join('')
}

// Map Excel column numbers to visible positions. Don't read a hidden cell,
// including a formula with no usable cached value.
function sheetColumns(sheet: XMLDocument) {
  const hidden = new Uint8Array(16_384)
  for (const col of elements(sheet, 'col')) {
    if (invisible(col)) hidden.fill(1, Number(col.getAttribute('min')) - 1, Number(col.getAttribute('max')))
  }
  const visible = new Map<number, number>()
  for (let col = 0; col < hidden.length && visible.size < 64; col++)
    if (!hidden[col]) visible.set(col, visible.size)
  return { hidden, visible }
}

function columnNumber(letters: string) {
  return [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
}
const invisible = (el: Element) => /^(1|true)$/i.test(el.getAttribute('hidden') ?? '')

// Read only saved values. Do not evaluate expressions, follow links or unpack
// arbitrary ZIP members. Sheet indices in the workbook need not be consecutive.
export function openWorkbook(bytes: Uint8Array): Workbook {
  const manifest = parts(bytes, ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml'])
  const relations = new Map<string, string>()
  for (const rel of elements(xml(manifest['xl/_rels/workbook.xml.rels']), 'Relationship')) {
    const path = rel.getAttribute('Target')?.match(/^(?:\/?xl\/)?(worksheets\/[^/\\]+\.xml)$/)?.[1]
    if (path && rel.getAttribute('TargetMode') !== 'External' && rel.getAttribute('Type')?.endsWith('/worksheet')) {
      relations.set(rel.getAttribute('Id')!, 'xl/' + path)
    }
  }
  const sheets = elements(xml(manifest['xl/workbook.xml']), 'sheet').flatMap(sheet => {
    const key = Array.from(sheet.attributes).find(a => a.localName === 'id')?.value
    const path = key && relations.get(key)
    if (!path || /hidden/i.test(sheet.getAttribute('state') ?? '')) return []
    return [{ path, name: sheet.getAttribute('name') || '工作表' }]
  })
  if (!sheets.length) throw new Error('没有可以读取的可见工作表。')
  const shared = manifest['xl/sharedStrings.xml']
  const strings = shared ? elements(xml(shared), 'si').map(richText) : []
  function value(cell: Element) {
    const type = cell.getAttribute('t')
    if (type === 'inlineStr') return richText(cell)
    const text = elements(cell, 'v')[0]?.textContent ?? ''
    if (type === 'e' || (!text && elements(cell, 'f').length)) throw new Error('有公式缺少有效计算结果，请在 Excel 中重新计算并保存，或仅粘贴值。')
    if (type !== 's') return text
    const item = strings[Number(text)]
    if (!text || item === undefined) throw new Error('工作表缺少文字数据，请重新保存。')
    return item
  }
  return {
    names: sheets.map(sheet => sheet.name),
    read(index) {
      const path = sheets[index].path
      const sheet = xml(parts(bytes, [path])[path])
      const { hidden, visible } = sheetColumns(sheet)
      // Index only vertical merges. Never expand horizontal titles, hidden
      // anchors, genuinely blank fields or the full extent of sparse ranges.
      const ends = new Map<string, number>()
      for (const cell of elements(sheet, 'mergeCell')) {
        const ref = cell.getAttribute('ref')?.match(/^([A-Z]{1,3})(\d+):\1(\d+)$/)
        if (ref) ends.set(ref[2] + ':' + columnNumber(ref[1]), Number(ref[3]))
      }
      const merged = new Map<number, { text: string; end: number }>()
      const rows: string[] = []
      let size = 0, number = 0
      const tooBig = '工作表过大。请选择最多 64 列、500 行流程数据复制粘贴。'
      for (const row of elements(sheet, 'row')) {
        const cells = elements(row, 'c')
        number = Number(row.getAttribute('r') ?? cells[0]?.getAttribute('r')?.match(/\d+$/)?.[0]) || number + 1
        if (invisible(row)) continue
        const fields: string[] = []
        let column = -1
        for (const cell of cells) {
          const letters = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0]
          column = letters ? columnNumber(letters) : column + 1
          if (hidden[column]) continue
          const text = value(cell)
          if (!text.trim()) continue
          const i = visible.get(column)
          if (i === undefined) throw new Error(tooBig)
          fields[i] = text
          const end = ends.get(number + ':' + column)
          if (end) merged.set(i, { text, end })
        }
        if (!fields.length) continue
        for (const [i, cell] of merged) if (number <= cell.end) fields[i] ??= cell.text
        if (rows.length === 1 && !rows[0].includes('\t') && tableHeaders(fields).named) rows.pop()
        size += fields.reduce((sum, text) => sum + text.length, 0)
        if (size > maxTableLength || rows.length > 500) throw new Error(tooBig)
        rows.push(fields.map(text => /["\t\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text).join('\t'))
      }
      if (!rows.length) throw new Error('工作表没有可见数据。')
      return rows.join('\n')
    },
  }
}
